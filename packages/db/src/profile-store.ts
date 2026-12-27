import type { Preferences, Theme } from "@v2/capabilities";
import { and, eq, isNull } from "drizzle-orm";

import { resolveDatabase } from "./database";
import type { DatabaseSource } from "./database";
import { account, member, organization, user, userSettings } from "./schema";

export type PersonProfileRow = {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  preferences: Preferences;
  hasPassword: boolean;
};

export type OrganizationChoiceRow = {
  id: string;
  name: string;
  role: string | null;
  personal: boolean;
};

export type ProfileStore = {
  profile(userId: string): Promise<PersonProfileRow | null>;
  hasPassword(userId: string): Promise<boolean>;
  updateProfile(input: { userId: string; name?: string; image?: string | null }): Promise<void>;
  updatePreferences(input: { userId: string; preferences: Partial<Preferences> }): Promise<void>;
  organizations(userId: string): Promise<OrganizationChoiceRow[]>;
  close(): Promise<void>;
};

function themeOf(value: string): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

export function createProfileStore(source: DatabaseSource): ProfileStore {
  const { database, pool } = resolveDatabase(source);

  async function upsertSettings(userId: string, changes: Partial<Preferences>): Promise<void> {
    const values = { ...changes, updatedAt: new Date() };

    await database
      .insert(userSettings)
      .values({ userId, ...values })
      .onConflictDoUpdate({ target: userSettings.userId, set: values });
  }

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
            preferences: {
              theme: themeOf(row.theme ?? "system"),
              timeZone: row.timeZone ?? "UTC",
              readAloud: row.readAloud ?? false,
              readAloudVoice: row.readAloudVoice ?? "",
            },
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

    async updatePreferences({ userId, preferences }) {
      const { theme, timeZone, readAloud, readAloudVoice } = preferences;
      const changes: Partial<Preferences> = {};
      if (theme !== undefined) changes.theme = theme;
      if (timeZone !== undefined) changes.timeZone = timeZone;
      if (readAloud !== undefined) changes.readAloud = readAloud;
      if (readAloudVoice !== undefined) changes.readAloudVoice = readAloudVoice;

      await upsertSettings(userId, changes);
    },

    async organizations(userId) {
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
