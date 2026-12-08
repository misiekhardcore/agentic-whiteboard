import {
  invoke,
  memberChangeRole,
  memberInvite,
  memberRemove,
  organizationCreate,
  organizationRead,
} from "@v2/capabilities";
import type { OrganizationView } from "@v2/capabilities";
import type { Refusal, Role } from "@v2/contracts";

import { capabilityContext } from "../capability-context";

import { auth } from "./auth";
import { clientIp } from "./clientIp";
import { createSlidingWindowLimiter } from "./rateLimit";
import type { SessionActor } from "./types";

const HOUR = 60 * 60 * 1_000;

const createByAddress = createSlidingWindowLimiter({ limit: 5, windowMs: HOUR });
const createByIp = createSlidingWindowLimiter({ limit: 10, windowMs: HOUR });

export type AccountResult =
  { ok: true; notice: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

function waitSentence(retryAfterSeconds: number): string {
  const wait =
    retryAfterSeconds >= 60
      ? `${Math.ceil(retryAfterSeconds / 60)} minute(s)`
      : `${retryAfterSeconds} second(s)`;
  return `Too many attempts. Try again in ${wait}.`;
}

function refusalResult(refusal: Refusal): AccountResult {
  return {
    ok: false,
    error: refusal.error,
    ...(refusal.fieldErrors ? { fieldErrors: refusal.fieldErrors } : {}),
  };
}

export async function loadOrganizationView(
  session: SessionActor,
  headers: Headers,
): Promise<OrganizationView | null> {
  const result = await invoke(organizationRead, capabilityContext(session, headers), {});
  return result.ok ? result.view : null;
}

export async function createOrganization({
  name,
  session,
  headers,
  now = Date.now(),
}: {
  name: string;
  session: SessionActor;
  headers: Headers;
  now?: number;
}): Promise<AccountResult> {
  const keys = [
    { limiter: createByAddress, key: `email:${session.person.email.toLowerCase()}` },
    { limiter: createByIp, key: `ip:${clientIp(headers)}` },
  ];

  for (const attempt of keys) {
    const check = attempt.limiter.check(attempt.key, now);
    if (!check.allowed) {
      return { ok: false, error: waitSentence(check.retryAfterSeconds) };
    }
  }

  const result = await invoke(organizationCreate, capabilityContext(session, headers), { name });
  if (!result.ok) return refusalResult(result);

  return { ok: true, notice: "Organization created." };
}

export async function switchAccount({
  organizationId,
  headers,
}: {
  organizationId: string;
  headers: Headers;
}): Promise<AccountResult> {
  try {
    await auth.api.setActiveOrganization({ body: { organizationId }, headers });
  } catch (error) {
    console.error(
      "[identity] switching account failed:",
      error instanceof Error ? error.message : error,
    );
    return { ok: false, error: "That account could not be opened. Try again." };
  }

  return { ok: true, notice: "Account switched." };
}

export async function inviteMember({
  email,
  role,
  session,
  headers,
}: {
  email: string;
  role: Role;
  session: SessionActor;
  headers: Headers;
}): Promise<AccountResult> {
  const result = await invoke(memberInvite, capabilityContext(session, headers), { email, role });
  if (!result.ok) return refusalResult(result);

  return { ok: true, notice: `Invitation sent to ${email.trim().toLowerCase()}.` };
}

export async function removeMember({
  memberId,
  session,
  headers,
}: {
  memberId: string;
  session: SessionActor;
  headers: Headers;
}): Promise<AccountResult> {
  const result = await invoke(memberRemove, capabilityContext(session, headers), { memberId });
  if (!result.ok) return refusalResult(result);

  return { ok: true, notice: "Member removed." };
}

export async function changeMemberRole({
  memberId,
  role,
  session,
  headers,
}: {
  memberId: string;
  role: Role;
  session: SessionActor;
  headers: Headers;
}): Promise<AccountResult> {
  const result = await invoke(memberChangeRole, capabilityContext(session, headers), {
    memberId,
    role,
  });
  if (!result.ok) return refusalResult(result);

  return { ok: true, notice: "Role updated." };
}
