import { and, eq, isNull } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { account, member, organization, user, userSettings } from "./schema";

export type Theme = "light" | "dark" | "system";

export type PersonProfileRow = {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  theme: Theme;
  timeZone: string;
  readAloud: boolean;
  readAloudVoice: string;
  hasPassword: boolean;
};

export type PersonalSettingsRow = {
  readAloud: boolean;
  readAloudVoice: string;
};

export type AccountChoiceRow = {
  id: string;
  name: string;
  role: string | null;
  personal: boolean;
};

export type ProfileStore = {
  profile(userId: string): Promise<PersonProfileRow | null>;
  hasPassword(userId: string): Promise<boolean>;
  updateProfile(input: { userId: string; name?: string; image?: string | null }): Promise<void>;
  updatePreferences(input: { userId: string; theme?: Theme; timeZone?: string }): Promise<void>;
  personalSettings(userId: string): Promise<PersonalSettingsRow>;
  saveReadAloud(input: { userId: string; enabled: boolean }): Promise<void>;
  saveReadAloudVoice(input: { userId: string; voice: string }): Promise<void>;
  accounts(userId: string): Promise<AccountChoiceRow[]>;
  close(): Promise<void>;
};

function themeOf(value: string): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

export function createProfileStore(source: DatabaseSource): ProfileStore {
  const { database, pool } = resolveDatabase(source);

  return {
    async profile(userId) {
      const rows = await database
        .select({
          userId: user.id,
          name: user.name,
          email: user.email,
          emailVerified: user.emailVerified,
          image: user.image,
          theme: userSettings.theme,
          timeZone: userSettings.timeZone,
          readAloud: userSettings.readAloud,
          readAloudVoice: userSettings.readAloudVoice,
          credentialAccountId: account.id,
        })
        .from(user)
        .leftJoin(account, and(eq(account.userId, user.id), eq(account.providerId, "credential")))
        .leftJoin(userSettings, eq(userSettings.userId, user.id))
        .where(eq(user.id, userId))
        .limit(1);

      const row = rows.at(0);

      return row === undefined
        ? null
        : {
            userId: row.userId,
            name: row.name,
            email: row.email,
            emailVerified: row.emailVerified,
            image: row.image,
            theme: themeOf(row.theme ?? "system"),
            timeZone: row.timeZone ?? "UTC",
            readAloud: row.readAloud ?? false,
            readAloudVoice: row.readAloudVoice ?? "",
            hasPassword: row.credentialAccountId !== null,
          };
    },

    async hasPassword(userId) {
      const rows = await database
        .select({ id: account.id })
        .from(account)
        .where(and(eq(account.userId, userId), eq(account.providerId, "credential")))
        .limit(1);

      return rows.length > 0;
    },

    async updateProfile({ userId, name, image }) {
      await database
        .update(user)
        .set({ name, image, updatedAt: new Date() })
        .where(eq(user.id, userId));
    },

    async updatePreferences({ userId, theme, timeZone }) {
      const changes = {
        ...(theme === undefined ? {} : { theme }),
        ...(timeZone === undefined ? {} : { timeZone }),
        updatedAt: new Date(),
      };

      await database
        .insert(userSettings)
        .values({ userId, ...changes })
        .onConflictDoUpdate({ target: userSettings.userId, set: changes });
    },

    async personalSettings(userId) {
      const rows = await database
        .select({
          readAloud: userSettings.readAloud,
          readAloudVoice: userSettings.readAloudVoice,
        })
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .limit(1);

      const row = rows.at(0);

      return {
        readAloud: row?.readAloud ?? false,
        readAloudVoice: row?.readAloudVoice ?? "",
      };
    },

    async saveReadAloud({ userId, enabled }) {
      await database
        .insert(userSettings)
        .values({ userId, readAloud: enabled, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: { readAloud: enabled, updatedAt: new Date() },
        });
    },

    async saveReadAloudVoice({ userId, voice }) {
      await database
        .insert(userSettings)
        .values({ userId, readAloudVoice: voice, updatedAt: new Date() })
        .onConflictDoUpdate({
          target: userSettings.userId,
          set: { readAloudVoice: voice, updatedAt: new Date() },
        });
    },

    async accounts(userId) {
      const people = await database
        .select({ name: user.name })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1);
      const person = people.at(0);
      if (person === undefined) return [];

      const organizations = await database
        .select({ id: organization.id, name: organization.name, role: member.role })
        .from(member)
        .innerJoin(organization, eq(organization.id, member.organizationId))
        .where(
          and(
            eq(member.userId, userId),
            eq(organization.personal, false),
            isNull(member.revokedAt),
          ),
        )
        .orderBy(organization.name);

      return [
        { id: userId, name: person.name, role: null, personal: true },
        ...organizations.map((row) => ({
          id: row.id,
          name: row.name,
          role: row.role,
          personal: false,
        })),
      ];
    },

    close: () => pool.end(),
  };
}
