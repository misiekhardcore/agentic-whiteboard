import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { Environment } from "@v2/config/env/read";

import { chatModelFromEnvironment, chatSelectionFromEnvironment } from "./providers";

export type ModelEnvironment = Environment;

export function modelFromEnvironment(env: ModelEnvironment = process.env): BaseChatModel | null {
  const selection = chatSelectionFromEnvironment(env, "CHAT");
  if (selection === null) return null;

  return chatModelFromEnvironment(env, selection, { maxRetries: 0 });
}
