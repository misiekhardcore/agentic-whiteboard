import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { MemberRecord, MembershipRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { organizationRefusal } from "../organization-error";
import { PERSONAL_ORGANIZATION_MEMBERS } from "../personal-organization";
import { refusal, success } from "../result";

export type ChangeRoleResource = {
  membership: MembershipRecord;
  target: MemberRecord;
};

export const memberChangeRole = defineCapability<
  { memberId: string; role: "owner" | "admin" | "member" },
  { role: "owner" | "admin" | "member" },
  ChangeRoleResource | typeof AGENT_CALL
>({
  name: "member_changeRole",
  description: "Change a member's role in the active organization.",
  input: z.object({
    memberId: z.string().min(1),
    role: z.enum(["owner", "admin", "member"]),
  }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);

    const membership = await context.organizations.membership({
      organizationId: person.organizationId,
      userId: person.userId,
    });
    if (membership === null) return null;

    const target = await context.organizations.member({
      organizationId: membership.organizationId,
      memberId: input.memberId,
    });
    if (target === null) return null;

    return { membership, target };
  },
  run: async (context, input, resource) => {
    if (resource === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["member_changeRole"]);

    const { membership, target } = resource;

    if (membership.personal) return refusal("forbidden", PERSONAL_ORGANIZATION_MEMBERS);

    const allowed = can(context.actor, "member_changeRole", {
      organizationId: membership.organizationId,
      role: membership.role,
      targetUserId: target.userId,
      targetRole: target.role,
      assignedRole: input.role,
    });

    if (!allowed) {
      return refusal(
        "forbidden",
        "Only an owner or admin can change a role; nobody changes their own, and only an owner can grant the owner role.",
      );
    }

    try {
      await context.organizations.changeRole({
        organizationId: membership.organizationId,
        memberId: target.memberId,
        role: input.role,
      });
    } catch (error) {
      return organizationRefusal(error);
    }

    return success({ role: input.role });
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "organization" }],
});
