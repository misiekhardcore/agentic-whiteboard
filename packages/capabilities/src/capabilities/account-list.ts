import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { AccountChoice, PersonProfile } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export type AccountOption = AccountChoice & { active: boolean };

export const accountList = defineCapability<
  Record<string, never>,
  { accounts: AccountOption[] },
  PersonProfile | typeof AGENT_CALL
>({
  name: "account.list",
  description: "List the accounts the person belongs to, with their role and the active one.",
  ports: ["people"],
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.people === undefined) return null;
    return context.people.profile(context.actor.userId);
  },
  run: async (context, _input, profile) => {
    if (profile === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["account.list"]);
    }

    const people = context.people;
    if (people === undefined) {
      return refusal("unavailable", "The profile is not available here.");
    }

    const accounts = await people.accounts(profile.userId);

    return success({
      accounts: accounts.map((account) => ({
        ...account,
        active: account.id === context.actor.accountId,
      })),
    });
  },
});
