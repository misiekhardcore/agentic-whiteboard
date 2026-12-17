import {
  organizationList,
  invoke,
  passwordChange,
  preferencesUpdate,
  profileRead,
  profileUpdate,
  sessionRevokeAll,
} from "@v2/capabilities";
import type { OrganizationOption, PersonProfile, Preferences } from "@v2/capabilities";
import type { Refusal } from "@v2/contracts";

import { capabilityContext } from "./capability-context";
import { peopleGateway } from "./identity/people-gateway";
import type { SessionActor } from "./identity/types";

type SettingsFailure = { ok: false; error: string; fieldErrors?: Record<string, string> };

export type SettingsResult = { ok: true; notice: string } | SettingsFailure;

export type UpdatePreferencesResult =
  { ok: true; notice: string; preferences: Preferences } | SettingsFailure;

function refused(refusal: Refusal): SettingsFailure {
  if (refusal.fieldErrors === undefined) return { ok: false, error: refusal.error };

  return { ok: false, error: refusal.error, fieldErrors: refusal.fieldErrors };
}

export async function loadProfile(
  session: SessionActor,
  headers: Headers,
): Promise<PersonProfile | null> {
  const result = await invoke(profileRead, capabilityContext(session, headers), {});
  return result.ok ? result.profile : null;
}

export async function loadProfileById(userId: string): Promise<PersonProfile | null> {
  return peopleGateway().profile(userId);
}

export async function loadOrganizations(
  session: SessionActor,
  headers: Headers,
): Promise<OrganizationOption[]> {
  const result = await invoke(organizationList, capabilityContext(session, headers), {});
  return result.ok ? result.organizations : [];
}

export async function updateProfile({
  name,
  image,
  session,
  headers,
}: {
  name?: string;
  image?: { contentType: string; bytes: ArrayBuffer } | null;
  session: SessionActor;
  headers: Headers;
}): Promise<SettingsResult> {
  const result = await invoke(profileUpdate, capabilityContext(session, headers), { name, image });

  return result.ok ? { ok: true, notice: "Profile saved." } : refused(result);
}

export async function updatePreferences({
  preferences,
  session,
  headers,
}: {
  preferences: Partial<Preferences>;
  session: SessionActor;
  headers: Headers;
}): Promise<UpdatePreferencesResult> {
  const result = await invoke(preferencesUpdate, capabilityContext(session, headers), preferences);

  return result.ok
    ? {
        ok: true,
        notice: "Preferences saved.",
        preferences: result,
      }
    : refused(result);
}

export async function changePassword({
  currentPassword,
  newPassword,
  session,
  headers,
}: {
  currentPassword: string;
  newPassword: string;
  session: SessionActor;
  headers: Headers;
}): Promise<SettingsResult> {
  const result = await invoke(passwordChange, capabilityContext(session, headers), {
    currentPassword,
    newPassword,
  });

  return result.ok
    ? { ok: true, notice: "Password changed. Every other session has ended." }
    : refused(result);
}

export async function revokeEverySession(
  session: SessionActor,
  headers: Headers,
): Promise<SettingsResult> {
  const result = await invoke(sessionRevokeAll, capabilityContext(session, headers), {});
  return result.ok ? { ok: true, notice: "Signed out everywhere." } : refused(result);
}
