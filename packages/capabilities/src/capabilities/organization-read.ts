import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { OrganizationView } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const organizationRead = defineCapability<
  Record<string, never>,
  { view: OrganizationView },
  OrganizationView | typeof AGENT_CALL
>({
  name: "organization.read",
  description: "Read the Organization section: role, members, invitations.",
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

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
  run: (_context, _input, view) =>
    view === AGENT_CALL
      ? refusal("forbidden", AGENT_ANSWERS["organization.read"])
      : success({ view }),
});
