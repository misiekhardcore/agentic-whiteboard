import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { PersonProfile } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const sessionRevokeAll = defineCapability<
  Record<string, never>,
  { signedOut: true },
  PersonProfile | typeof AGENT_CALL
>({
  name: "session.revokeAll",
  description: "End every session of the person.",
  ports: ["people"],
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.people === undefined) return null;
    return context.people.profile(context.actor.userId);
  },
  run: async (context, _input, profile) => {
    if (profile === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["session.revokeAll"]);
    }

    const people = context.people;
    if (people === undefined) {
      return refusal("unavailable", "The profile is not available here.");
    }

    if (!can(context.actor, "session.revokeAll", { userId: profile.userId })) {
      return refusal("forbidden", "You can only end your own sessions.");
    }

    await people.revokeSessions(profile.userId);

    return success({ signedOut: true as const });
  },
});
