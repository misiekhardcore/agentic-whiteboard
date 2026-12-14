"use server";

import type { Theme } from "@v2/capabilities";
import { refresh } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";

import { routes, signInPath } from "@/src/routes";
import { requireActor } from "@/src/server/identity/actor";
import type { AuthFormState } from "@/src/server/identity/formState";
import {
  changePassword,
  revokeEverySession,
  updatePreferences,
  updateProfile,
} from "@/src/server/settings";
import type { SettingsResult } from "@/src/server/settings";
import { THEME_COOKIE, THEME_MAX_AGE_SECONDS } from "@/src/server/theme";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

function stateOf(result: SettingsResult): AuthFormState {
  return result.ok ? { error: null, notice: result.notice } : { error: result.error };
}

function themeOf(value: string): Theme | undefined {
  return value === "light" || value === "dark" || value === "system" ? value : undefined;
}

export async function updateProfileAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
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

  if (!result.ok) return stateOf(result);

  refresh();
  return stateOf(result);
}

export async function updatePreferencesAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const theme = themeOf(field(formData, "theme"));
  const timeZone = field(formData, "timeZone");

  const preferences: { theme?: Theme; timeZone?: string } = {};
  if (theme !== undefined) preferences.theme = theme;
  if (timeZone.length > 0) preferences.timeZone = timeZone;

  const result = await updatePreferences({ ...preferences, session, headers: await headers() });

  if (!result.ok) return stateOf(result);
  if (theme !== undefined) {
    (await cookies()).set(THEME_COOKIE, theme, {
      path: "/",
      maxAge: THEME_MAX_AGE_SECONDS,
      sameSite: "lax",
      httpOnly: true,
    });
  }

  refresh();
  return stateOf(result);
}

export async function changePasswordAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const currentPassword = field(formData, "currentPassword");
  const newPassword = field(formData, "newPassword");
  const confirmPassword = field(formData, "confirmPassword");

  if (currentPassword.length === 0 || newPassword.length === 0) {
    return { error: "Enter your current password and a new one." };
  }
  if (newPassword !== confirmPassword) {
    return { error: "The new password and its confirmation do not match." };
  }

  const result = await changePassword({
    currentPassword,
    newPassword,
    session,
    headers: await headers(),
  });

  return stateOf(result);
}

export async function signOutEverywhereAction(): Promise<void> {
  const session = await requireActor();
  if (session === null) redirect(signInPath(routes.dashboardSettings));

  const result = await revokeEverySession(session, await headers());
  if (!result.ok) return;

  redirect(signInPath());
}
