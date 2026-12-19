import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { modelKeyKek } from "@v2/config/env/model-key";
import type { Environment } from "@v2/config/env/read";
import type { ModelProvider, ModelSource, SecretUseCase } from "@v2/contracts";
import type { OrganizationSecretRecord, SecretStores } from "@v2/db";
import { open } from "@v2/secrets";

import {
  chatModelFromCredentials,
  chatSelectionFromEnvironment,
  providerCredentials,
} from "./providers";
import type { ChatModelOptions, ChatSelection } from "./providers";

export type ModelEnvironment = Environment;

export type ResolvedModel = {
  model: BaseChatModel;
  provider: ModelProvider;
  modelName: string;
  source: ModelSource;
  useCase: SecretUseCase;
  secret: { organizationId: string; useCase: SecretUseCase } | null;
  apiKey: string | null;
  redactions: readonly string[];
};

export class ModelKeyUnreadableError extends Error {
  readonly code = "model-key-unreadable";

  constructor() {
    super("The organization's stored model key cannot be read.");
    this.name = "ModelKeyUnreadableError";
  }
}

export class ModelBaseUrlMissingError extends Error {
  readonly code = "model-base-url-missing";

  constructor() {
    super("The organization's stored model secret needs a base URL.");
    this.name = "ModelBaseUrlMissingError";
  }
}

export function resolveModelFromStoredSecret(input: {
  secret: OrganizationSecretRecord;
  env?: ModelEnvironment;
  options?: ChatModelOptions;
  useCase?: SecretUseCase;
}): ResolvedModel {
  const env = input.env ?? process.env;
  const kek = modelKeyKek(env);
  if (kek === null) throw new ModelKeyUnreadableError();

  let apiKey: string;
  try {
    apiKey = open(input.secret.keyCiphertext, {
      kek,
      organizationId: input.secret.organizationId,
    });
  } catch {
    throw new ModelKeyUnreadableError();
  }

  const baseUrl = input.secret.baseUrl?.trim();
  if (baseUrl === undefined || baseUrl.length === 0) throw new ModelBaseUrlMissingError();

  const model = chatModelFromCredentials(
    {
      provider: input.secret.provider,
      apiKey,
      baseUrl,
    },
    input.secret.modelName,
    input.options ?? {},
  );

  return {
    model,
    provider: input.secret.provider,
    modelName: input.secret.modelName,
    source: "organization",
    useCase: input.useCase ?? input.secret.useCase,
    secret: { organizationId: input.secret.organizationId, useCase: input.secret.useCase },
    apiKey,
    redactions: [apiKey],
  };
}

export function modelFromStoredSecret(input: {
  secret: OrganizationSecretRecord;
  env?: ModelEnvironment;
  options?: ChatModelOptions;
}): BaseChatModel {
  return resolveModelFromStoredSecret(input).model;
}

function resolvedFromEnvironment(
  env: ModelEnvironment,
  selection: ChatSelection,
  options: ChatModelOptions,
  useCase: SecretUseCase,
): ResolvedModel {
  const credentials = providerCredentials(
    env,
    selection.provider,
    `${selection.useCase}_AI_PROVIDER`,
  );
  const model = chatModelFromCredentials(credentials, selection.model, options);

  return {
    model,
    provider: selection.provider,
    modelName: selection.model,
    source: "deployment",
    useCase,
    secret: null,
    apiKey: credentials.apiKey,
    redactions: [credentials.apiKey],
  };
}

export function resolveModelFromEnvironment(
  env: ModelEnvironment = process.env,
): ResolvedModel | null {
  const selection = chatSelectionFromEnvironment(env, "CHAT");
  if (selection === null) return null;

  return resolvedFromEnvironment(env, selection, { maxRetries: 0 }, "chat");
}

export function modelFromEnvironment(env: ModelEnvironment = process.env): BaseChatModel | null {
  return resolveModelFromEnvironment(env)?.model ?? null;
}

export type OrganizationModelInput = {
  organizationId: string;
  secrets: SecretStores | null;
  env?: ModelEnvironment;
};

export async function resolveChatModelForOrganization(
  input: OrganizationModelInput,
): Promise<ResolvedModel | null> {
  const env = input.env ?? process.env;
  const secret =
    input.secrets === null
      ? null
      : await input.secrets.findOne({ organizationId: input.organizationId, useCase: "chat" });

  if (secret === null) return resolveModelFromEnvironment(env);

  return resolveModelFromStoredSecret({
    secret,
    env,
    options: { maxRetries: 0 },
    useCase: "chat",
  });
}

export async function chatModelForOrganization(
  input: OrganizationModelInput,
): Promise<BaseChatModel | null> {
  return (await resolveChatModelForOrganization(input))?.model ?? null;
}
