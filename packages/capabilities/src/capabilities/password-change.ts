import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { PersonProfile } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const PASSWORD_MIN_LENGTH = 8;

export const passwordChange = defineCapability<
  { currentPassword: string; newPassword: string },
  { changed: true },
  PersonProfile | typeof AGENT_CALL
>({
  name: "password.change",
  description: "Change the person's password from the current one.",
  ports: ["people"],
  input: z.object({
    currentPassword: z.string().min(1),
    newPassword: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters.`),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.people === undefined) return null;
    return context.people.profile(context.actor.userId);
  },
  run: async (context, input, profile) => {
    if (profile === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["password.change"]);
    }

    const people = context.people;
    if (people === undefined) {
      return refusal("unavailable", "The profile is not available here.");
    }

    if (!can(context.actor, "password.change", { userId: profile.userId })) {
      return refusal("forbidden", "You can only change your own password.");
    }

    const outcome = await people.changePassword({
      userId: profile.userId,
      currentPassword: input.currentPassword,
      newPassword: input.newPassword,
    });

    if (outcome === "no-password") {
      return refusal(
        "conflict",
        "This account signs in with a provider, so it has no password to change. Set one with Forgot password on the sign-in page.",
      );
    }

    if (outcome === "wrong-password") {
      return refusal("invalid-input", "That current password is not right.", {
        fieldErrors: { currentPassword: "That current password is not right." },
      });
    }

    return success({ changed: true as const });
  },
});
