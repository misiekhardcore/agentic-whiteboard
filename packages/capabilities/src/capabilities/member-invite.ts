import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { accountRefusal } from "../account-error";
import { can } from "../can";
import type { MembershipRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

/**
 * Inviting is an account-management write, so the rule is `member.invite` in
 * the one table: an owner or admin may invite, and only an owner may create
 * another owner. The membership the rule reads is the one loaded by
 * `authorize`, never the session's copy.
 */
export const memberInvite = defineCapability<
  { email: string; role: "owner" | "admin" | "member" },
  { invited: true },
  MembershipRecord
>({
  name: "member.invite",
  description: "Invite an email address to the active organization with a role.",
  effect: "write",
  callers: ["human"],
  guidance: {
    family: "organization",
    route: "/dashboard/organization",
    action: "Open Organization",
    steps: [
      {
        page: "Settings → Organization",
        control: "the Invite someone form",
        outcome: "takes the address and the role the new member will hold.",
      },
      {
        page: "Settings → Organization",
        control: "Send invitation",
        outcome:
          "emails a link that expires in 48 hours and joins them with that role when they accept.",
      },
    ],
  },
  input: z.object({
    email: z.string().trim().min(3).max(320),
    role: z.enum(["owner", "admin", "member"]),
  }),
  output: z.object({ invited: z.literal(true) }),
  authorize: async (context) => {
    const person = personOf(context.actor);
    return context.organizations.membership({
      organizationId: person.accountId,
      userId: person.userId,
    });
  },
  run: async (context, input, membership) => {
    const allowed = can(context.actor, "member.invite", {
      accountId: membership.organizationId,
      role: membership.role,
      assignedRole: input.role,
    });

    if (!allowed) {
      return refusal(
        "forbidden",
        "Only an owner or admin can invite people, and only an owner can invite another owner.",
      );
    }

    const email = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return refusal("invalid-input", "Enter a valid email address.", {
        fieldErrors: { email: "Enter a valid email address." },
      });
    }

    try {
      await context.organizations.invite({
        organizationId: membership.organizationId,
        email,
        role: input.role,
      });
    } catch (error) {
      return accountRefusal(error);
    }

    return success({ invited: true });
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "account" }],
});
