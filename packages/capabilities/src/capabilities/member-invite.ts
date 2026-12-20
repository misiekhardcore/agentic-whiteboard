import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { MembershipRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { organizationRefusal } from "../organization-error";
import { PERSONAL_ORGANIZATION_MEMBERS } from "../personal-organization";
import { refusal, success } from "../result";

export const memberInvite = defineCapability<
  { email: string; role: "owner" | "admin" | "member" },
  { invited: true },
  MembershipRecord | typeof AGENT_CALL
>({
  name: "member.invite",
  description: "Invite an email address to the active organization with a role.",
  input: z.object({
    email: z.string().trim().min(3).max(320),
    role: z.enum(["owner", "admin", "member"]),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);
    return context.organizations.membership({
      organizationId: person.organizationId,
      userId: person.userId,
    });
  },
  run: async (context, input, membership) => {
    if (membership === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["member.invite"]);

    if (membership.personal) return refusal("forbidden", PERSONAL_ORGANIZATION_MEMBERS);

    const allowed = can(context.actor, "member.invite", {
      organizationId: membership.organizationId,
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
      return organizationRefusal(error);
    }

    return success<{ invited: true }>({ invited: true });
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "organization" }],
});
