import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { accountRefusal, AccountActionError } from "../account-error";
import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { OrganizationFacts } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

/** A name is trimmed and shown as typed; two organizations may share one. */
export const ORGANIZATION_NAME_MAX = 60;

/** How many UUIDs creation may try before a collision is reported. */
const SLUG_ATTEMPTS = 3;

/**
 * One name in, an organization out. The person is its owner and it becomes the
 * session's active account; the slug is a UUID so no address carries the
 * organization's name and two organizations called the same thing never
 * collide.
 *
 * Two gates stand before the write, both read fresh: the address must be
 * verified, and the person may own one organization. A refusal names its gate,
 * so the section can say which one applies.
 */
export const organizationCreate = defineCapability<
  { name: string },
  { slug: string },
  OrganizationFacts | typeof AGENT_CALL
>({
  name: "organization.create",
  description: "Create an organization owned by the signed-in person, with a generated slug.",
  input: z.object({
    name: z.string().max(ORGANIZATION_NAME_MAX, `Use at most ${ORGANIZATION_NAME_MAX} characters.`),
  }),
  output: z.object({ slug: z.string() }),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    return context.organizations.facts(context.actor.userId);
  },
  run: async (context, input, facts) => {
    if (facts === AGENT_CALL) return refusal("forbidden", AGENT_ANSWERS["organization.create"]);

    const person = personOf(context.actor);

    const name = input.name.trim();
    if (name.length === 0) {
      return refusal("invalid-input", "Give the organization a name.", {
        fieldErrors: { name: "Give the organization a name." },
      });
    }

    if (!facts.emailVerified) {
      return refusal("forbidden", "Verify your email address before creating an organization.");
    }

    if (facts.ownedOrganizations >= 1) {
      return refusal(
        "forbidden",
        "You already own an organization. Switch to it from the account menu to manage it.",
      );
    }

    let lastError: unknown = null;

    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt += 1) {
      const slug = crypto.randomUUID();

      try {
        await context.organizations.create({
          userId: person.userId,
          name,
          slug,
        });
        return success({ slug });
      } catch (error) {
        lastError = error;
        // Only a slug collision is worth another UUID; anything else is the
        // answer, and retrying it would hide the reason.
        if (!(error instanceof AccountActionError) || error.code !== "conflict") break;
      }
    }

    return accountRefusal(lastError);
  },
  // The person sees a new owned organization and a new active account; no other
  // member exists yet, so this is their own topic rather than the account's.
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "person" }],
});
