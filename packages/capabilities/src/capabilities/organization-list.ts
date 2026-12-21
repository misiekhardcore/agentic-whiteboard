import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { OrganizationChoice, PersonProfile } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

export type OrganizationOption = OrganizationChoice & { active: boolean };

export const organizationList = defineCapability<
  Record<string, unknown>,
  { organizations: OrganizationOption[] },
  PersonProfile | typeof AGENT_CALL
>({
  name: "organization_list",
  description: "List the organizations the person belongs to, with their role and the active one.",
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.people === undefined) return null;
    return context.people.profile(context.actor.userId);
  },
  run: async (context, _input, profile) => {
    if (profile === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["organization_list"]);
    }

    const people = context.people;
    if (people === undefined) {
      return refusal("unavailable", "The profile is not available here.");
    }

    const organizations = await people.organizations(profile.userId);

    return success({
      organizations: organizations.map((organization) => ({
        ...organization,
        active: organization.organization.id === context.actor.organizationId,
      })),
    });
  },
});
