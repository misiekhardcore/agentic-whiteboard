import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { modelKeyKek } from "@v2/config/env/model-key";
import type { Environment } from "@v2/config/env/read";
import type { OrganizationSecretRecord, SecretStores } from "@v2/db";
import { open } from "@v2/secrets";

import {
  chatModelFromCredentials,
  chatModelFromEnvironment,
  chatSelectionFromEnvironment,
} from "./providers";
import type { ChatModelOptions } from "./providers";

export type ModelEnvironment = Environment;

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

export function modelFromStoredSecret(input: {
  secret: OrganizationSecretRecord;
  env?: ModelEnvironment;
  options?: ChatModelOptions;
}): BaseChatModel {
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

  return chatModelFromCredentials(
    {
      provider: input.secret.provider,
      apiKey,
      baseUrl,
    },
    input.secret.modelName,
    input.options ?? {},
  );
}

export function modelFromEnvironment(env: ModelEnvironment = process.env): BaseChatModel | null {
  const selection = chatSelectionFromEnvironment(env, "CHAT");
  if (selection === null) return null;

  return chatModelFromEnvironment(env, selection, { maxRetries: 0 });
}

export type OrganizationModelInput = {
  organizationId: string;
  secrets: SecretStores | null;
  env?: ModelEnvironment;
};

export async function chatModelForOrganization(
  input: OrganizationModelInput,
): Promise<BaseChatModel | null> {
  const env = input.env ?? process.env;
  const secret =
    input.secrets === null
      ? null
      : await input.secrets.findOne({ organizationId: input.organizationId, useCase: "chat" });

  if (secret === null) return modelFromEnvironment(env);

  return modelFromStoredSecret({ secret, env, options: { maxRetries: 0 } });
}
