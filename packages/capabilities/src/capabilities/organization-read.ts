import { z } from "zod";

import { can } from "../can";
import type { OrganizationView } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

const roleSchema = z.enum(["owner", "admin", "member"]);

const accountSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  role: roleSchema,
  memberCount: z.number().int().nonnegative(),
});

const viewSchema = z.object({
  account: z.object({ id: z.string(), name: z.string(), personal: z.boolean() }),
  role: roleSchema.nullable(),
  facts: z.object({ emailVerified: z.boolean(), ownedOrganizations: z.number().int() }),
  owned: z.array(accountSummarySchema),
  memberOf: z.array(accountSummarySchema),
  members: z.array(
    z.object({
      memberId: z.string(),
      organizationId: z.string(),
      userId: z.string(),
      role: roleSchema,
      name: z.string(),
      email: z.string(),
    }),
  ),
  invitations: z.array(
    z.object({
      id: z.string(),
      email: z.string(),
      role: roleSchema,
      expiresAt: z.string(),
    }),
  ),
});

export const organizationRead = defineCapability<
  Record<string, never>,
  { view: OrganizationView },
  OrganizationView
>({
  name: "organization.read",
  description:
    "Read the active account's Organization section: role, members, pending invitations and the person's organizations.",
  effect: "read",
  callers: ["human"],
  input: z.object({}),
  output: z.object({ view: viewSchema }),
  authorize: async (context) => {
    if (context.actor.type !== "user") return null;

    const view = await context.organizations.view({
      userId: context.actor.userId,
      accountId: context.actor.accountId,
    });

    if (view === null) return null;

    if (view.account.personal) return view;

    return view.role !== null &&
      can(context.actor, "member.read", { accountId: view.account.id, role: view.role })
      ? view
      : null;
  },
  run: (_context, _input, view) => success({ view }),
});
