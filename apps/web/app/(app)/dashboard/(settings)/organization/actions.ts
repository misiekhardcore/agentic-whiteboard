"use server";

import { isRole } from "@v2/contracts";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import { type AuthFormState } from "@/src/server/identity/formState";
import type { AccountResult } from "@/src/server/identity/organizations";
import {
  changeMemberRole,
  createOrganization,
  inviteMember,
  removeMember,
  switchAccount,
  updateOrganization,
} from "@/src/server/identity/organizations";
import { resendVerification } from "@/src/server/identity/verification";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function stateOf(result: AccountResult): AuthFormState {
  return result.ok ? { error: null, notice: result.notice } : { error: result.error };
}

export async function createOrganizationAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const name = field(formData, "name");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  const result = await createOrganization({
    name,
    session,
    headers: await headers(),
  });

  if (!result.ok) return { ...stateOf(result), values: { name } };

  refresh();
  return stateOf(result);
}

export async function inviteMemberAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = field(formData, "email");
  const role = field(formData, "role");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (!isRole(role)) {
    return { error: "Choose a role.", values: { email } };
  }

  const result = await inviteMember({
    email,
    role,
    session,
    headers: await headers(),
  });

  if (!result.ok) return { ...stateOf(result), values: { email } };

  refresh();
  return stateOf(result);
}

export async function removeMemberAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const memberId = field(formData, "memberId");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (memberId.length === 0) return { error: "That member could not be found." };

  const result = await removeMember({ memberId, session, headers: await headers() });
  if (!result.ok) return stateOf(result);

  refresh();
  return stateOf(result);
}

export async function changeMemberRoleAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const memberId = field(formData, "memberId");
  const role = field(formData, "role");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (memberId.length === 0) return { error: "That member could not be found." };
  if (!isRole(role)) return { error: "Choose a role." };

  const result = await changeMemberRole({
    memberId,
    role,
    session,
    headers: await headers(),
  });
  if (!result.ok) return stateOf(result);

  refresh();
  return stateOf(result);
}

export async function switchAccountAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const organizationId = field(formData, "organizationId");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (organizationId.length === 0) return { error: "That account could not be found." };

  const result = await switchAccount({ organizationId, headers: await headers() });
  if (!result.ok) return stateOf(result);

  refresh();
  return stateOf(result);
}

export async function resendVerificationAction(
  _previous: AuthFormState,
  _formData: FormData,
): Promise<AuthFormState> {
  void _previous;
  void _formData;

  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));
  if (session.person.emailVerified) {
    return { error: "Your address is already verified." };
  }

  const result = await resendVerification({
    email: session.person.email,
    headers: await headers(),
  });

  return result.ok
    ? { error: null, notice: "Verification link sent. Check that inbox." }
    : { error: result.error };
}

export async function updateOrganizationAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  const logo = formData.get("logo");
  const file = logo instanceof File && logo.size > 0 ? logo : null;

  const result = await updateOrganization({
    name: field(formData, "name"),
    ...(file === null ? {} : { logo: { contentType: file.type, bytes: await file.arrayBuffer() } }),
    session,
    headers: await headers(),
  });

  if (!result.ok) return stateOf(result);

  refresh();
  return stateOf(result);
}
