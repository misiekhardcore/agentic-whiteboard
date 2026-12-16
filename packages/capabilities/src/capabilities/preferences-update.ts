import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { PersonProfile, Preferences } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const THEMES = ["light", "dark", "system"] as const;

export const MAX_READ_ALOUD_VOICE_NAME = 120;

export function knownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

const preferencesInput = z
  .object({
    theme: z.enum(THEMES).optional(),
    timeZone: z.string().min(1).optional(),
    readAloud: z.boolean().optional(),
    readAloudVoice: z.string().trim().max(MAX_READ_ALOUD_VOICE_NAME).optional(),
  })
  .refine(
    (input) =>
      input.theme !== undefined ||
      input.timeZone !== undefined ||
      input.readAloud !== undefined ||
      input.readAloudVoice !== undefined,
    "Choose a preference to change.",
  );

export const preferencesUpdate = defineCapability<
  Partial<Preferences>,
  Preferences,
  PersonProfile | typeof AGENT_CALL
>({
  name: "preferences.update",
  description: "Change the person's theme, time zone, read aloud switch and voice.",
  input: preferencesInput,
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.people === undefined) return null;
    return context.people.profile(context.actor.userId);
  },
  run: async (context, input, profile) => {
    if (profile === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["preferences.update"]);
    }

    const people = context.people;
    if (people === undefined) {
      return refusal("unavailable", "The profile is not available here.");
    }

    if (!can(context.actor, "preferences.update", { userId: profile.userId })) {
      return refusal("forbidden", "You can only change your own preferences.");
    }

    const timeZone = input.timeZone?.trim();
    const readAloudVoice = input.readAloudVoice;

    if (timeZone !== undefined && !knownTimeZone(timeZone)) {
      return refusal("invalid-input", "Choose a time zone the browser knows.", {
        fieldErrors: { timeZone: "Choose a time zone the browser knows." },
      });
    }

    const changes: Partial<Preferences> = {};
    if (input.theme !== undefined) changes.theme = input.theme;
    if (timeZone !== undefined) changes.timeZone = timeZone;
    if (input.readAloud !== undefined) changes.readAloud = input.readAloud;
    if (readAloudVoice !== undefined) changes.readAloudVoice = readAloudVoice;

    await people.updatePreferences({ userId: profile.userId, preferences: changes });

    return success({ ...profile.preferences, ...changes });
  },
  changes: () => [{ key: CHANGE_KEYS.profile, scope: "person" }],
});
