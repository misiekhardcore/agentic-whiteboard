import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { PersonProfile } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const profileRead = defineCapability<
  Record<string, never>,
  { profile: PersonProfile },
  PersonProfile | typeof AGENT_CALL
>({
  name: "profile.read",
  description:
    "Read the person's name, email, picture, theme, time zone and whether the account has a password.",
  ports: ["people"],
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
