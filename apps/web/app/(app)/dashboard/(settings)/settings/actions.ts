"use server";

import { THEMES } from "@v2/capabilities";
import type { Preferences } from "@v2/capabilities";
import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import type {
  ChangePasswordFormState,
  UpdatePreferencesFormState,
  UpdateProfileFormState,
} from "./formState";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import {
  changePassword,
  revokeEverySession,
  updatePreferences,
  updateProfile,
} from "@/src/server/settings";
import { failedFormState, initialFormState } from "@/src/ui/forms/formState";
import { BROWSER_DEFAULT_VOICE } from "@/src/ui/speech/read-aloud";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function updateProfileAction(
  _previous: UpdateProfileFormState,
  formData: FormData,
): Promise<UpdateProfileFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const name = field(formData, "name");
  const removed = formData.get("removePicture") === "on";
  const picture = formData.get("picture");
  const file = picture instanceof File && picture.size > 0 ? picture : null;

  const profile: { name?: string; image?: { contentType: string; bytes: ArrayBuffer } | null } = {};
  if (name.length > 0) profile.name = name;
  if (removed) profile.image = null;
  if (file !== null) profile.image = { contentType: file.type, bytes: await file.arrayBuffer() };

  const result = await updateProfile({ ...profile, session, headers: await headers() });

  if (!result.ok) return failedFormState({ name }, result.error, result.fieldErrors);

  refresh();
  return initialFormState({ name });
}

export async function updatePreferencesAction(
  _previous: UpdatePreferencesFormState,
  formData: FormData,
): Promise<UpdatePreferencesFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const theme = THEMES.find((option) => option === field(formData, "theme"));
  const timeZone = field(formData, "timeZone");
  const voice = field(formData, "readAloudVoice");
  const values: Preferences = {
    theme: theme ?? _previous.values.theme,
    timeZone: timeZone.length > 0 ? timeZone : _previous.values.timeZone,
    readAloud: formData.get("readAloud") === "true",
    readAloudVoice: voice === BROWSER_DEFAULT_VOICE ? "" : voice,
  };
  const preferences: Partial<Preferences> = {
    readAloud: values.readAloud,
    readAloudVoice: values.readAloudVoice,
  };
  if (theme !== undefined) preferences.theme = theme;
  if (timeZone.length > 0) preferences.timeZone = timeZone;

  const result = await updatePreferences({ preferences, session, headers: await headers() });

  if (!result.ok) return failedFormState(values, result.error, result.fieldErrors);

  refresh();
  return initialFormState(result.preferences);
}

export async function changePasswordAction(
  _previous: ChangePasswordFormState,
  formData: FormData,
): Promise<ChangePasswordFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const currentPassword = field(formData, "currentPassword");
  const newPassword = field(formData, "newPassword");
  const confirmPassword = field(formData, "confirmPassword");

  if (currentPassword.length === 0 || newPassword.length === 0) {
    return failedFormState<Record<string, never>>({}, "Enter your current password and a new one.");
  }
  if (newPassword !== confirmPassword) {
    return failedFormState<Record<string, never>>(
      {},
      "The new password and its confirmation do not match.",
    );
  }

  const result = await changePassword({
    currentPassword,
    newPassword,
    session,
    headers: await headers(),
  });

  if (!result.ok) {
    return failedFormState<Record<string, never>>({}, result.error, result.fieldErrors);
  }

  return initialFormState<Record<string, never>>({});
}

export async function signOutEverywhereAction(): Promise<void> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const result = await revokeEverySession(session, await headers());
  if (!result.ok) return;

  redirect(signInPath());
}
