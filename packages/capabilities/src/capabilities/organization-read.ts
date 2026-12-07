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

/**
 * The Organization section's whole read: the active account, the person's role
 * in it, their other organizations and — for a shared account — its members and
 * pending invitations. It answers the personal account too, because the create
 * form lives on the same section and needs the facts that gate it.
 */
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
  guidance: {
    family: "organization",
    route: "/dashboard/organization",
    action: "Open Organization",
    steps: [
      {
        page: "Settings → Organization → Members",
        control: "the members list",
        outcome: "shows everyone in the account and the role each one holds.",
      },
      {
        page: "Settings → Organization",
        control: "Pending invitations",
        outcome: "shows the offers that have not been accepted yet and when each one expires.",
      },
    ],
  },
  input: z.object({}),
  output: z.object({ view: viewSchema }),
  authorize: async (context) => {
    if (context.actor.type !== "user") return null;

    const view = await context.organizations.view({
      userId: context.actor.userId,
      accountId: context.actor.accountId,
    });

    if (view === null) return null;

    // The personal account is managed by the person it is; a shared account's
    // members section is a management surface, so the same rule the navigation
    // reads decides whether the route exists for this actor at all.
    if (view.account.personal) return view;

    return view.role !== null &&
      can(context.actor, "member.read", { accountId: view.account.id, role: view.role })
      ? view
      : null;
  },
  run: (_context, _input, view) => success({ view }),
});
