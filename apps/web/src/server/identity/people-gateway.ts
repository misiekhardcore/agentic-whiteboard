import type { AccountChoice, PersonGateway, PersonProfile, Theme } from "@v2/capabilities";
import { isRole } from "@v2/contracts";
import { APIError } from "better-auth/api";

import { auth } from "./auth";
import { profileStore } from "./profile-store";

function profileOf(row: {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  theme: string;
  timeZone: string;
  readAloud: boolean;
  readAloudVoice: string;
  hasPassword: boolean;
}): PersonProfile {
  return {
    userId: row.userId,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    image: row.image,
    theme: themeOf(row.theme),
    timeZone: row.timeZone,
    readAloud: row.readAloud,
    readAloudVoice: row.readAloudVoice,
    hasPassword: row.hasPassword,
  };
}

function themeOf(value: string): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

function accountsOf(
  rows: { id: string; name: string; role: string | null; personal: boolean }[],
): AccountChoice[] {
  return rows.map((row) => ({
    ...row,
    role: row.role === null || !isRole(row.role) ? null : row.role,
  }));
}

function wrongPassword(error: unknown): boolean {
  if (!(error instanceof APIError)) return false;
  const body: unknown = error.body;
  if (typeof body !== "object" || body === null || !("code" in body)) return false;
  return body.code === "INVALID_PASSWORD";
}

export function peopleGateway(headers?: Headers): PersonGateway {
  function requireHeaders(): Headers {
    if (headers === undefined) throw new Error("The account settings need a request.");
    return headers;
  }

  return {
    async profile(userId) {
      const row = await profileStore().profile(userId);
      return row === null ? null : profileOf(row);
    },

    updateProfile: (input) => profileStore().updateProfile(input),

    updatePreferences: (input) => profileStore().updatePreferences(input),

    saveReadAloud: (input) => profileStore().saveReadAloud(input),

    saveReadAloudVoice: (input) => profileStore().saveReadAloudVoice(input),

    async changePassword({ userId, currentPassword, newPassword }) {
      if (!(await profileStore().hasPassword(userId))) return "no-password";

      try {
        await auth.api.changePassword({
          body: { currentPassword, newPassword, revokeOtherSessions: false },
          headers: requireHeaders(),
        });
      } catch (error) {
        if (wrongPassword(error)) return "wrong-password";
        throw error;
      }

      await auth.api.revokeOtherSessions({ headers: requireHeaders() });

      return "changed";
    },

    async revokeSessions() {
      await auth.api.revokeSessions({ headers: requireHeaders() });
    },

    async accounts(userId) {
      return accountsOf(await profileStore().accounts(userId));
    },
  };
}
