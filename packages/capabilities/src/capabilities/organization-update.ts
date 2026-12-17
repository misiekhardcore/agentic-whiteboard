import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { MembershipRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { removeImage, storeImage } from "../media/images";
import { organizationRefusal } from "../organization-error";
import { PERSONAL_ORGANIZATION_MEMBERS } from "../personal-organization";
import { avatarImage } from "../profile/avatar";
import { refusal, success } from "../result";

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
  description: "Change the organization's name and picture.",
  input: z.object({
    name: z.string().optional(),
    logo: z.any().optional(),
    slug: z.string().optional(),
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
    if (membership === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["organization.update"]);
    }

    const person = personOf(context.actor);

    if (membership.personal) {
      return refusal("forbidden", PERSONAL_ORGANIZATION_MEMBERS);
    }

    if (input.slug !== undefined) {
      return refusal(
        "forbidden",
        "The organization's address is fixed when the organization is created and cannot change.",
      );
    }

    const renaming = input.name !== undefined;
    const branding = input.logo !== undefined;

    if (!renaming && !branding) {
      return refusal("invalid-input", "Change the organization's name or picture.");
    }

    const resource = { organizationId: membership.organizationId, role: membership.role };

    let name: string | undefined;
    if (renaming) {
      name = input.name?.trim();
      if (name !== undefined && name.length === 0) {
        return refusal("invalid-input", "Give the organization a name.", {
          fieldErrors: { name: "Give the organization a name." },
        });
      }

      if (!can(context.actor, "organization.rename", resource)) {
        return refusal("forbidden", "Only the organization's owner can rename it.");
      }
    }

    if (branding && !can(context.actor, "organization.update", resource)) {
      return refusal("forbidden", "Only an owner or admin can change the organization's picture.");
    }

    let logo: string | null | undefined;
    if (input.logo === null) {
      logo = null;
    } else if (input.logo !== undefined) {
      const uploaded = avatarImage(input.logo);
      if (!uploaded.ok) return uploaded;

      const stored = await storeImage(context, {
        organizationId: membership.organizationId,
        uploadedByUserId: person.userId,
        contentType: uploaded.contentType,
        bytes: uploaded.bytes,
      });
      if (!stored.ok) return stored;

      logo = stored.url;
    }

    const view =
      logo === undefined
        ? null
        : await context.organizations.view({
            userId: person.userId,
            organizationId: membership.organizationId,
          });
    const previousLogo = view === null ? null : view.organization.logo;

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
      return organizationRefusal(error);
    }

    if (logo !== undefined) await removeImage(context, previousLogo);

    const saved: { name?: string; logo?: string | null } = {};
    if (name !== undefined) saved.name = name;
    if (logo !== undefined) saved.logo = logo;

    return success(saved);
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "organization" }],
});
