import { modelKeyKek } from "@v2/config/env/model-key";
import { CHANGE_KEYS, MODEL_PROVIDERS, SECRET_USE_CASES } from "@v2/contracts";
import type {
  ModelProvider,
  OrganizationSecretsView,
  SecretUseCase,
  SecretView,
} from "@v2/contracts";
import { seal } from "@v2/secrets";
import { z } from "zod";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { MembershipRecord, OrganizationSecretRecord } from "../context";
import { defineCapability } from "../define";
import { personOf } from "../internals";
import { refusal, success } from "../result";

const DEFAULT_PROVIDER: ModelProvider = "openai";
const MASK_PREFIX = "••••";
const MODEL_NAME_MAX = 200;
const BASE_URL_MAX = 2_000;

function emptyView(): SecretView {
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

function viewOfRecord(record: OrganizationSecretRecord): SecretView {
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

function viewOf(records: OrganizationSecretRecord[]): OrganizationSecretsView {
  const chat = records.find((record) => record.useCase === "chat");
  const title = records.find((record) => record.useCase === "title");

  return {
    chat: chat === undefined ? emptyView() : viewOfRecord(chat),
    title: title === undefined ? emptyView() : viewOfRecord(title),
  };
}

function maskOf(key: string): string {
  return `${MASK_PREFIX}${key.slice(-4)}`;
}

function useCaseLabel(useCase: SecretUseCase): string {
  return useCase === "chat" ? "chat" : "title";
}

export const organizationSecretRead = defineCapability<
  Record<string, unknown>,
  { view: OrganizationSecretsView },
  MembershipRecord | typeof AGENT_CALL
>({
  name: "organization.secret.read",
  description:
    "Read the organization's chat and title model secrets: provider, base URL, model name, masked key and last failure.",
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
      return refusal("forbidden", AGENT_ANSWERS["organization.secret.read"]);
    }

    const records = await context.organizations.secrets(membership.organizationId);
    return success({ view: viewOf(records) });
  },
});

export const organizationSecretWrite = defineCapability<
  {
    useCase: SecretUseCase;
    provider: ModelProvider;
    baseUrl?: string | null;
    modelName: string;
    key?: string;
  },
  { mask: string },
  MembershipRecord | typeof AGENT_CALL
>({
  name: "organization.secret.write",
  description:
    "Save one of the organization's chat or title model secrets: provider, base URL, model name and API key.",
  input: z.object({
    useCase: z.enum(SECRET_USE_CASES),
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
      return refusal("forbidden", AGENT_ANSWERS["organization.secret.write"]);
    }

    const resource = { organizationId: membership.organizationId, role: membership.role };
    if (!can(context.actor, "organization.secret.write", resource)) {
      return refusal("forbidden", "Only an owner or admin can change the organization's secrets.");
    }

    const person = personOf(context.actor);
    const existing = await context.organizations.secrets(membership.organizationId);
    const current = existing.find((record) => record.useCase === input.useCase) ?? null;
    const submittedKey = input.key?.trim() ?? "";
    const keepsStoredKey =
      submittedKey.length === 0 || (current !== null && submittedKey === current.keyMask);
    const label = useCaseLabel(input.useCase);

    let keyCiphertext: string;
    let keyMask: string;

    if (keepsStoredKey) {
      if (current === null) {
        const message = `Enter the provider's API key for the ${label} model.`;
        return refusal("invalid-input", message, { fieldErrors: { key: message } });
      }

      keyCiphertext = current.keyCiphertext;
      keyMask = current.keyMask;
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

    const record: OrganizationSecretRecord = {
      organizationId: membership.organizationId,
      useCase: input.useCase,
      provider: input.provider,
      baseUrl: input.baseUrl?.trim() || null,
      modelName: input.modelName.trim(),
      keyCiphertext,
      keyMask,
      updatedByUserId: person.userId,
      updatedAt: new Date(),
      lastFailureReason: current?.lastFailureReason ?? null,
      lastFailedAt: current?.lastFailedAt ?? null,
    };

    await context.organizations.saveSecret(record);

    return success({ mask: keyMask });
  },
  changes: () => [{ key: CHANGE_KEYS.organization, scope: "organization" }],
});
