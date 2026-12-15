import {
  accountList,
  invoke,
  passwordChange,
  preferencesUpdate,
  profileRead,
  profileUpdate,
  sessionRevokeAll,
} from "@v2/capabilities";
import type { AccountOption, PersonProfile, Theme } from "@v2/capabilities";
import type { Refusal } from "@v2/contracts";

import { capabilityContext } from "./capability-context";
import { peopleGateway } from "./identity/people-gateway";
import type { SessionActor } from "./identity/types";

export type SettingsResult =
  { ok: true; notice: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };

function refused(refusal: Refusal): SettingsResult {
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

export async function loadAccounts(
  session: SessionActor,
  headers: Headers,
): Promise<AccountOption[]> {
  const result = await invoke(accountList, capabilityContext(session, headers), {});
  return result.ok ? result.accounts : [];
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
  theme,
  timeZone,
  session,
  headers,
}: {
  theme?: Theme;
  timeZone?: string;
  session: SessionActor;
  headers: Headers;
}): Promise<SettingsResult> {
  const result = await invoke(preferencesUpdate, capabilityContext(session, headers), {
    theme,
    timeZone,
  });

  return result.ok ? { ok: true, notice: "Preferences saved." } : refused(result);
}

export async function saveReadAloud({
  enabled,
  session,
  headers,
}: {
  enabled: boolean;
  session: SessionActor;
  headers: Headers;
}): Promise<SettingsResult> {
  const result = await invoke(preferencesUpdate, capabilityContext(session, headers), {
    readAloud: enabled,
  });

  return result.ok
    ? { ok: true, notice: `Saved. Read aloud is ${result.readAloud ? "on" : "off"}.` }
    : refused(result);
}

export async function saveReadAloudVoice({
  voice,
  session,
  headers,
}: {
  voice: string;
  session: SessionActor;
  headers: Headers;
}): Promise<SettingsResult> {
  const result = await invoke(preferencesUpdate, capabilityContext(session, headers), {
    readAloudVoice: voice,
  });

  return result.ok
    ? {
        ok: true,
        notice: `Saved. Replies will be read in ${result.readAloudVoice || "your browser's default voice"}.`,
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
