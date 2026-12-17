import { modelKeyKek } from "@v2/config/env/model-key";
import { CHANGE_KEYS, MODEL_PROVIDERS } from "@v2/contracts";
import type { ModelConfigView, ModelProvider } from "@v2/contracts";
import { seal } from "@v2/secrets";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { MembershipRecord, ModelConfigRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

const DEFAULT_PROVIDER: ModelProvider = "openai";
const MASK_PREFIX = "••••";
const MODEL_NAME_MAX = 200;
const BASE_URL_MAX = 2_000;

function viewOf(record: ModelConfigRecord | null): ModelConfigView {
  if (record === null) {
    return {
      mask: "",
      provider: DEFAULT_PROVIDER,
      baseUrl: null,
      modelName: "",
      configured: false,
      lastFailureReason: null,
      lastFailedAt: null,
    };
  }

  return {
    mask: record.keyMask,
    provider: record.provider,
    baseUrl: record.baseUrl,
    modelName: record.modelName,
    configured: true,
    lastFailureReason: record.lastFailureReason,
    lastFailedAt: record.lastFailedAt?.toISOString() ?? null,
  };
}

function maskOf(key: string): string {
  return `${MASK_PREFIX}${key.slice(-4)}`;
}

export const organizationModelConfigRead = defineCapability<
  Record<string, never>,
  { view: ModelConfigView },
  MembershipRecord | typeof AGENT_CALL
>({
  name: "organization.modelConfig.read",
  description:
    "Read the organization's agent model settings: provider, base URL, model name, masked key and last failure.",
  input: z.object({}),
  authorize: async (context) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const person = personOf(context.actor);
    return context.organizations.membership({
      organizationId: person.organizationId,
      userId: person.userId,
    });
  },
  run: async (context, _input, membership) => {
    if (membership === AGENT_CALL) {
      return refusal("forbidden", AGENT_ANSWERS["organization.modelConfig.read"]);
    }

    const record = await context.organizations.modelConfig(membership.organizationId);
    return success({ view: viewOf(record) });
  },
});

export const organizationModelConfigWrite = defineCapability<
  {
    provider: ModelProvider;
    baseUrl?: string | null;
    modelName: string;
    key?: string;
  },
  { mask: string },
  MembershipRecord | typeof AGENT_CALL
>({
  name: "organization.modelConfig.write",
  description: "Save the organization's agent model provider, base URL, model name and API key.",
  input: z.object({
    provider: z.enum(MODEL_PROVIDERS),
    baseUrl: z.string().trim().max(BASE_URL_MAX).nullable().optional(),
    modelName: z.string().trim().min(1).max(MODEL_NAME_MAX),
    key: z.string().optional(),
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
      return refusal("forbidden", AGENT_ANSWERS["organization.modelConfig.write"]);
    }

    const resource = { organizationId: membership.organizationId, role: membership.role };
    if (!can(context.actor, "organization.modelConfig.write", resource)) {
      return refusal("forbidden", "Only an owner or admin can change the agent model settings.");
    }

    const person = personOf(context.actor);
    const existing = await context.organizations.modelConfig(membership.organizationId);
    const submittedKey = input.key?.trim() ?? "";
    const keepsStoredKey =
      submittedKey.length === 0 || (existing !== null && submittedKey === existing.keyMask);

    let keyCiphertext: string;
    let keyMask: string;

    if (keepsStoredKey) {
      if (existing === null) {
        return refusal("invalid-input", "Enter the provider's API key.", {
          fieldErrors: { key: "Enter the provider's API key." },
        });
      }

      keyCiphertext = existing.keyCiphertext;
      keyMask = existing.keyMask;
    } else {
      const kek = modelKeyKek(process.env);
      if (kek === null) {
        return refusal(
          "unavailable",
          "This deployment cannot store a model key because MODEL_KEY_KEK is not configured. Ask an operator to set it, then save again.",
        );
      }

      keyCiphertext = seal(submittedKey, { kek, organizationId: membership.organizationId });
      keyMask = maskOf(submittedKey);
    }

    const baseUrl = input.baseUrl?.trim() || null;
    const modelName = input.modelName.trim();
    const record: ModelConfigRecord = {
      organizationId: membership.organizationId,
      provider: input.provider,
      baseUrl,
      modelName,
      keyCiphertext,
      keyMask,
      updatedByUserId: person.userId,
      updatedAt: new Date(),
      lastFailureReason: existing?.lastFailureReason ?? null,
      lastFailedAt: existing?.lastFailedAt ?? null,
    };

    await context.organizations.saveModelConfig(record);

    return success({ mask: keyMask });
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "organization" }],
});
