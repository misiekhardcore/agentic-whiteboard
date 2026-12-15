import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { PersonProfile, Theme } from "../context";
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

export const preferencesUpdate = defineCapability<
  { theme?: Theme; timeZone?: string; readAloud?: boolean; readAloudVoice?: string },
  { theme: Theme; timeZone: string; readAloud: boolean; readAloudVoice: string },
  PersonProfile | typeof AGENT_CALL
>({
  name: "preferences.update",
  description: "Change the person's theme, time zone, read aloud switch and voice.",
  input: z.object({
    theme: z.enum(THEMES).optional(),
    timeZone: z.string().min(1).optional(),
    readAloud: z.boolean().optional(),
    readAloudVoice: z.string().trim().max(MAX_READ_ALOUD_VOICE_NAME).optional(),
  }),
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

    if (
      input.theme === undefined &&
      input.timeZone === undefined &&
      input.readAloud === undefined &&
      input.readAloudVoice === undefined
    ) {
      return refusal("invalid-input", "Choose a preference to change.");
    }

    if (input.timeZone !== undefined && !knownTimeZone(input.timeZone.trim())) {
      return refusal("invalid-input", "Choose a time zone the browser knows.", {
        fieldErrors: { timeZone: "Choose a time zone the browser knows." },
      });
    }

    const timeZone = input.timeZone?.trim();
    const readAloudVoice = input.readAloudVoice?.trim();

    if (input.theme !== undefined || timeZone !== undefined) {
      await people.updatePreferences({ userId: profile.userId, theme: input.theme, timeZone });
    }
    if (input.readAloud !== undefined) {
      await people.saveReadAloud({ userId: profile.userId, enabled: input.readAloud });
    }
    if (readAloudVoice !== undefined) {
      await people.saveReadAloudVoice({ userId: profile.userId, voice: readAloudVoice });
    }

    return success({
      theme: input.theme ?? profile.theme,
      timeZone: timeZone ?? profile.timeZone,
      readAloud: input.readAloud ?? profile.readAloud,
      readAloudVoice: readAloudVoice ?? profile.readAloudVoice,
    });
  },
  changes: () => [{ key: CHANGE_KEYS.profile, scope: "person" }],
});
