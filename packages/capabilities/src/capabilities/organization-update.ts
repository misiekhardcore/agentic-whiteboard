import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { accountRefusal } from "../account-error";
import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { MembershipRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { PERSONAL_ACCOUNT_MEMBERS } from "../personal-account";
import { avatarDataUrl, isRefusal } from "../profile/avatar";
import { refusal, success } from "../result";

export const ORGANIZATION_LOGO_MAX = 512 * 1024;

export const organizationUpdate = defineCapability<
  {
    name?: string;
    logo?: { contentType: string; bytes: unknown } | null;
    slug?: string;
  },
  { name?: string; logo?: string | null },
  MembershipRecord | typeof AGENT_CALL
>({
  name: "organization.update",
  description: "Human-only: change the account's name and picture.",
  input: z.object({
    name: z.string().optional(),
    logo: z.any().optional(),
    slug: z.string().optional(),
  }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);
    return context.organizations.membership({
      organizationId: person.accountId,
      userId: person.userId,
    });
  },
  run: async (context, input, membership) => {
    if (membership === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["organization.update"]);
    }

    if (membership.personal) {
      return refusal("forbidden", PERSONAL_ACCOUNT_MEMBERS);
    }

    if (input.slug !== undefined) {
      return refusal(
        "forbidden",
        "The account's address is fixed when the account is created and cannot change.",
      );
    }

    const renaming = input.name !== undefined;
    const branding = input.logo !== undefined;

    if (!renaming && !branding) {
      return refusal("invalid-input", "Change the account's name or picture.");
    }

    const resource = { accountId: membership.organizationId, role: membership.role };

    let name: string | undefined;
    if (renaming) {
      name = input.name?.trim();
      if (name !== undefined && name.length === 0) {
        return refusal("invalid-input", "Give the account a name.", {
          fieldErrors: { name: "Give the account a name." },
        });
      }

      if (!can(context.actor, "organization.rename", resource)) {
        return refusal("forbidden", "Only the account's owner can rename it.");
      }
    }

    let logo: string | null | undefined;
    if (input.logo === null) {
      logo = null;
    } else if (input.logo !== undefined) {
      const stored = avatarDataUrl(input.logo);
      if (isRefusal(stored)) return stored;
      logo = stored;
    }

    if (branding && !can(context.actor, "organization.update", resource)) {
      return refusal("forbidden", "Only an owner or admin can change the account's picture.");
    }

    try {
      if (name !== undefined) {
        await context.organizations.rename({
          organizationId: membership.organizationId,
          name,
        });
      }
      if (logo !== undefined) {
        await context.organizations.setLogo({
          organizationId: membership.organizationId,
          logo,
        });
      }
    } catch (error) {
      return accountRefusal(error);
    }

    const saved: { name?: string; logo?: string | null } = {};
    if (name !== undefined) saved.name = name;
    if (logo !== undefined) saved.logo = logo;

    return success(saved);
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "account" }],
});
