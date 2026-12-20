import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { PersonProfile } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const profileRead = defineCapability<
  Record<string, unknown>,
  { profile: PersonProfile },
  PersonProfile | typeof AGENT_CALL
>({
  name: "profile.read",
  description:
    "Read the person's name, email, picture, theme, time zone, read aloud settings and whether the person has a password.",
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.people === undefined) return null;
    return context.people.profile(context.actor.userId);
  },
  run: (_context, _input, profile) =>
    profile === AGENT_CALL
      ? refusal("forbidden", AGENT_ANSWERS["profile.read"])
      : success({ profile }),
});
