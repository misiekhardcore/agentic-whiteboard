"use server";

import { isRole, MODEL_PROVIDERS, SECRET_USE_CASES } from "@v2/contracts";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import type {
  ChangeMemberRoleFormState,
  CreateOrganizationFormState,
  InviteMemberFormState,
  RemoveMemberFormState,
  ResendVerificationFormState,
  SwitchOrganizationFormState,
  UpdateOrganizationFormState,
  UpdateSecretFormState,
} from "./formState";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import {
  changeMemberRole,
  createOrganization,
  inviteMember,
  removeMember,
  switchOrganization,
  updateOrganization,
  updateSecret,
} from "@/src/server/identity/organizations";
import { resendVerification } from "@/src/server/identity/verification";
import { failedFormState, initialFormState } from "@/src/ui/forms/formState";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function createOrganizationAction(
  _previous: CreateOrganizationFormState,
  formData: FormData,
): Promise<CreateOrganizationFormState> {
  const name = field(formData, "name");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  const result = await createOrganization({
    name,
    session,
    headers: await headers(),
  });

  if (!result.ok) return failedFormState({ name }, result.error, result.fieldErrors);

  refresh();
  return initialFormState({ name: "" });
}

export async function inviteMemberAction(
  _previous: InviteMemberFormState,
  formData: FormData,
): Promise<InviteMemberFormState> {
  const email = field(formData, "email");
  const role = field(formData, "role");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (!isRole(role)) {
    return failedFormState({ email, role }, "Choose a role.");
  }

  const result = await inviteMember({
    email,
    role,
    session,
    headers: await headers(),
  });

  if (!result.ok) return failedFormState({ email, role }, result.error, result.fieldErrors);

  refresh();
  return initialFormState({ email: "", role });
}

export async function removeMemberAction(
  _previous: RemoveMemberFormState,
  formData: FormData,
): Promise<RemoveMemberFormState> {
  const memberId = field(formData, "memberId");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (memberId.length === 0) {
    return failedFormState({ memberId }, "That member could not be found.");
  }

  const result = await removeMember({ memberId, session, headers: await headers() });
  if (!result.ok) return failedFormState({ memberId }, result.error, result.fieldErrors);

  refresh();
  return initialFormState({ memberId });
}

export async function changeMemberRoleAction(
  _previous: ChangeMemberRoleFormState,
  formData: FormData,
): Promise<ChangeMemberRoleFormState> {
  const memberId = field(formData, "memberId");
  const role = field(formData, "role");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (memberId.length === 0) {
    return failedFormState({ memberId, role }, "That member could not be found.");
  }
  if (!isRole(role)) return failedFormState({ memberId, role }, "Choose a role.");

  const result = await changeMemberRole({
    memberId,
    role,
    session,
    headers: await headers(),
  });
  if (!result.ok) return failedFormState({ memberId, role }, result.error, result.fieldErrors);

  refresh();
  return initialFormState({ memberId, role });
}

export async function switchOrganizationAction(
  _previous: SwitchOrganizationFormState,
  formData: FormData,
): Promise<SwitchOrganizationFormState> {
  const organizationId = field(formData, "organizationId");
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  if (organizationId.length === 0) {
    return failedFormState({ organizationId }, "That organization could not be found.");
  }

  const result = await switchOrganization({ organizationId, headers: await headers() });
  if (!result.ok) {
    return failedFormState({ organizationId }, result.error, result.fieldErrors);
  }

  redirect(routes.dashboardOrganization);
}

export async function resendVerificationAction(
  _previous: ResendVerificationFormState,
  _formData: FormData,
): Promise<ResendVerificationFormState> {
  void _previous;
  void _formData;

  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));
  if (session.person.emailVerified) {
    return failedFormState<Record<string, never>>({}, "Your address is already verified.");
  }

  const result = await resendVerification({
    email: session.person.email,
    headers: await headers(),
  });

  if (!result.ok) {
    return failedFormState<Record<string, never>>({}, result.error);
  }

  return initialFormState<Record<string, never>>({});
}

export async function updateOrganizationAction(
  _previous: UpdateOrganizationFormState,
  formData: FormData,
): Promise<UpdateOrganizationFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  const name = field(formData, "name");
  const logo = formData.get("logo");
  const file = logo instanceof File && logo.size > 0 ? logo : null;

  const result = await updateOrganization({
    name,
    logo: file === null ? undefined : { contentType: file.type, bytes: await file.arrayBuffer() },
    session,
    headers: await headers(),
  });

  if (!result.ok) return failedFormState({ name }, result.error, result.fieldErrors);

  refresh();
  return initialFormState({ name });
}

export async function updateSecretAction(
  _previous: UpdateSecretFormState,
  formData: FormData,
): Promise<UpdateSecretFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardOrganization));

  const values = {
    useCase: field(formData, "useCase"),
    provider: field(formData, "provider"),
    baseUrl: field(formData, "baseUrl"),
    modelName: field(formData, "modelName"),
  };

  const useCase = SECRET_USE_CASES.find((option) => option === values.useCase);
  if (useCase === undefined) return failedFormState(values, "Choose a secret.");

  const provider = MODEL_PROVIDERS.find((option) => option === values.provider);
  if (provider === undefined) return failedFormState(values, "Choose a provider.");

  const result = await updateSecret({
    useCase,
    provider,
    baseUrl: values.baseUrl || null,
    modelName: values.modelName,
    key: field(formData, "key"),
    session,
    headers: await headers(),
  });

  if (!result.ok) return failedFormState(values, result.error, result.fieldErrors);

  refresh();
  return initialFormState(values);
}
