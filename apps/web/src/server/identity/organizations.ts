import {
  invoke,
  memberChangeRole,
  memberInvite,
  memberRemove,
  organizationCreate,
  organizationRead,
  organizationSecretRead,
  organizationSecretWrite,
  organizationUpdate,
} from "@v2/capabilities";
import type { OrganizationView } from "@v2/capabilities";
import type {
  ModelProvider,
  OrganizationSecretsView,
  Refusal,
  Role,
  SecretUseCase,
} from "@v2/contracts";
import type { RateLimitStore } from "@v2/db";

import { capabilityContext } from "../capability-context";

import { auth } from "./auth";
import { clientIp } from "./clientIp";
import { createSlidingWindowLimiter } from "./rateLimit";
import type { WindowRule } from "./rateLimit";
import { rateLimitStore } from "./rateLimitStore";
import type { SessionActor } from "./types";

const HOUR = 60 * 60 * 1_000;

const CREATE_ORGANIZATION_ADDRESS: WindowRule = {
  action: "create-organization-address",
  limit: 5,
  windowMs: HOUR,
};
const CREATE_ORGANIZATION_IP: WindowRule = {
  action: "create-organization-ip",
  limit: 10,
  windowMs: HOUR,
};

export type OrganizationResult =
  { ok: true; notice: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

function waitSentence(retryAfterSeconds: number): string {
  const wait =
    retryAfterSeconds >= 60
      ? `${Math.ceil(retryAfterSeconds / 60)} minute(s)`
      : `${retryAfterSeconds} second(s)`;
  return `Too many attempts. Try again in ${wait}.`;
}

function refusalResult(refusal: Refusal): OrganizationResult {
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

export async function loadSecrets(
  session: SessionActor,
  headers: Headers,
): Promise<OrganizationSecretsView | null> {
  const result = await invoke(organizationSecretRead, capabilityContext(session, headers), {});
  return result.ok ? result.view : null;
}

export async function createOrganization({
  name,
  session,
  headers,
  now = Date.now(),
  store = rateLimitStore(),
}: {
  name: string;
  session: SessionActor;
  headers: Headers;
  now?: number;
  store?: RateLimitStore;
}): Promise<OrganizationResult> {
  const attempts = [
    {
      rule: CREATE_ORGANIZATION_ADDRESS,
      key: `email:${session.person.email.toLowerCase()}`,
    },
    { rule: CREATE_ORGANIZATION_IP, key: `ip:${clientIp(headers)}` },
  ];

  for (const attempt of attempts) {
    const check = await createSlidingWindowLimiter(attempt.rule, store).check(attempt.key, now);
    if (!check.allowed) {
      return { ok: false, error: waitSentence(check.retryAfterSeconds) };
    }
  }

  const result = await invoke(organizationCreate, capabilityContext(session, headers), { name });
  if (!result.ok) return refusalResult(result);

  return { ok: true, notice: "Organization created." };
}

export async function switchOrganization({
  organizationId,
  headers,
}: {
  organizationId: string;
  headers: Headers;
}): Promise<OrganizationResult> {
  try {
    await auth.api.setActiveOrganization({ body: { organizationId }, headers });
  } catch (error) {
    console.error(
      "[identity] switching organization failed:",
      error instanceof Error ? error.message : error,
    );
    return { ok: false, error: "That organization could not be opened. Try again." };
  }

  return { ok: true, notice: "Organization switched." };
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
}): Promise<OrganizationResult> {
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
}): Promise<OrganizationResult> {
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
}): Promise<OrganizationResult> {
  const result = await invoke(memberChangeRole, capabilityContext(session, headers), {
    memberId,
    role,
  });
  if (!result.ok) return refusalResult(result);

  return { ok: true, notice: "Role updated." };
}

export async function updateOrganization({
  name,
  logo,
  session,
  headers,
}: {
  name?: string;
  logo?: { contentType: string; bytes: ArrayBuffer } | null;
  session: SessionActor;
  headers: Headers;
}): Promise<OrganizationResult> {
  const changes: { name?: string; logo?: { contentType: string; bytes: ArrayBuffer } | null } = {};
  if (name !== undefined) changes.name = name;
  if (logo !== undefined) changes.logo = logo;

  const result = await invoke(organizationUpdate, capabilityContext(session, headers), changes);

  return result.ok ? { ok: true, notice: "Organization saved." } : refusalResult(result);
}

export async function updateSecret({
  useCase,
  provider,
  baseUrl,
  modelName,
  key,
  session,
  headers,
}: {
  useCase: SecretUseCase;
  provider: ModelProvider;
  baseUrl: string | null;
  modelName: string;
  key: string;
  session: SessionActor;
  headers: Headers;
}): Promise<OrganizationResult> {
  const result = await invoke(organizationSecretWrite, capabilityContext(session, headers), {
    useCase,
    provider,
    baseUrl,
    modelName,
    key,
  });

  return result.ok
    ? { ok: true, notice: `${useCase === "chat" ? "Chat" : "Title"} secret saved.` }
    : refusalResult(result);
}
