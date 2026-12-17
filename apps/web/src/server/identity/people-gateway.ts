import type {
  OrganizationChoice,
  PersonGateway,
  PersonProfile,
  Preferences,
} from "@v2/capabilities";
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
  preferences: Preferences;
  hasPassword: boolean;
}): PersonProfile {
  return {
    userId: row.userId,
    name: row.name,
    email: row.email,
    emailVerified: row.emailVerified,
    image: row.image,
    preferences: row.preferences,
    hasPassword: row.hasPassword,
  };
}

function organizationsOf(
  rows: { id: string; name: string; role: string | null; personal: boolean }[],
): OrganizationChoice[] {
  return rows.map((row) => ({
    organization: { id: row.id, name: row.name, personal: row.personal },
    member: { role: row.role === null || !isRole(row.role) ? null : row.role },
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
    if (headers === undefined) throw new Error("The settings need a request.");
    return headers;
  }

  return {
    async profile(userId) {
      const row = await profileStore().profile(userId);
      return row === null ? null : profileOf(row);
    },

    updateProfile: (input) => profileStore().updateProfile(input),

    updatePreferences: (input) => profileStore().updatePreferences(input),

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

    async organizations(userId) {
      return organizationsOf(await profileStore().organizations(userId));
    },
  };
}
