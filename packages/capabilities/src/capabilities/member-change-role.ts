import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { accountRefusal } from "../account-error";
import { can } from "../can";
import type { MemberRecord, MembershipRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export type ChangeRoleResource = {
  membership: MembershipRecord;
  target: MemberRecord;
};

/**
 * Changing a role reads both rows first: the caller's role decides whether they
 * may, and the target's decides whether that person is touchable. Nobody edits
 * their own role, and only an owner grants or changes the owner role.
 */
export const memberChangeRole = defineCapability<
  { memberId: string; role: "owner" | "admin" | "member" },
  { role: "owner" | "admin" | "member" },
  ChangeRoleResource
>({
  name: "member.changeRole",
  description: "Change a member's role in the active organization.",
  effect: "write",
  callers: ["human"],
  guidance: {
    family: "organization",
    route: "/dashboard/organization",
    action: "Open Organization",
    steps: [
      {
        page: "Settings → Organization → Members",
        control: "the role select on their row",
        outcome: "offers Member or Admin for the person you may change.",
      },
      {
        page: "Settings → Organization → Members",
        control: "Save",
        outcome: "changes their role; only an owner grants or changes the owner role.",
      },
    ],
  },
  input: z.object({
    memberId: z.string().min(1),
    role: z.enum(["owner", "admin", "member"]),
  }),
  output: z.object({ role: z.enum(["owner", "admin", "member"]) }),
  authorize: async (context, input) => {
    const person = personOf(context.actor);

    const membership = await context.organizations.membership({
      organizationId: person.accountId,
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
  run: async (context, input, { membership, target }) => {
    const allowed = can(context.actor, "member.changeRole", {
      accountId: membership.organizationId,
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
      return accountRefusal(error);
    }

    return success({ role: input.role });
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "account" }],
});
