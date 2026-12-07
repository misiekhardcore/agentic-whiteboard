import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { accountRefusal } from "../account-error";
import { can } from "../can";
import type { MemberRecord, MembershipRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

export type MemberActionResource = {
  membership: MembershipRecord;
  target: MemberRecord;
};

/**
 * Removing a member is authorized against both memberships: the caller's role
 * and the target's, so an admin cannot remove an owner and nobody removes
 * themselves. The target is loaded by `authorize`, which is also what makes a
 * member id from another account not found rather than forbidden.
 */
export const memberRemove = defineCapability<
  { memberId: string },
  { removed: true },
  MemberActionResource
>({
  name: "member.remove",
  description: "Remove a member from the active organization.",
  effect: "write",
  callers: ["human"],
  guidance: {
    family: "organization",
    route: "/dashboard/organization",
    action: "Open Organization",
    steps: [
      {
        page: "Settings → Organization → Members",
        control: "the row for the person",
        outcome: "shows their role and the controls you may use on it.",
      },
      {
        page: "Settings → Organization → Members",
        control: "Remove",
        outcome: "takes them out of the account immediately; the work they did stays.",
      },
    ],
  },
  input: z.object({ memberId: z.string().min(1) }),
  output: z.object({ removed: z.literal(true) }),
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
  run: async (context, _input, { membership, target }) => {
    const allowed = can(context.actor, "member.remove", {
      accountId: membership.organizationId,
      role: membership.role,
      targetUserId: target.userId,
      targetRole: target.role,
    });

    if (!allowed) {
      return refusal(
        "forbidden",
        "Only an owner or admin can remove someone, and an admin cannot remove the owner.",
      );
    }

    try {
      await context.organizations.remove({
        organizationId: membership.organizationId,
        memberId: target.memberId,
      });
    } catch (error) {
      return accountRefusal(error);
    }

    return success({ removed: true });
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "account" }],
});
