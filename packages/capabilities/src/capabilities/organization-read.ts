import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { OrganizationView } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export const organizationRead = defineCapability<
  Record<string, unknown>,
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
      organizationId: context.actor.organizationId,
    });

    if (view === null) return null;

    if (view.organization.personal) return view;

    return can(context.actor, "member.read", {
      organizationId: view.organization.id,
      role: view.role,
    })
      ? view
      : null;
  },
  run: (_context, _input, view) =>
    view === AGENT_CALL
      ? refusal("forbidden", AGENT_ANSWERS["organization.read"])
      : success({ view }),
});
