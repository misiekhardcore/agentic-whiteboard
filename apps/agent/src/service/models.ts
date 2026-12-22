import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { Environment } from "@v2/config/env/read";
import type { AgentRun } from "@v2/db";

import {
  ModelBaseUrlMissingError,
  ModelKeyUnreadableError,
  resolveChatModelForOrganization,
} from "../agent/model";
import type { ResolvedModel } from "../agent/model";
import { type ModelCallResult, sanitizeErrorReason } from "../agent/model-usage";
import { chatSelectionFromEnvironment } from "../agent/providers";
import { resolveTitleModelForOrganization } from "../agent/title";

import type { Resolved } from "./context";

export const MODEL_NOT_CONFIGURED = "The agent's model is not configured for this deployment.";

export function modelFailureCode(error: unknown): string | null {
  return error instanceof ModelKeyUnreadableError || error instanceof ModelBaseUrlMissingError
    ? error.code
    : null;
}

function environmentSelection(env: Environment, useCase: "CHAT" | "TITLE") {
  try {
    return chatSelectionFromEnvironment(env, useCase);
  } catch {
    return null;
  }
}

function injectedModel(
  model: BaseChatModel,
  useCase: "chat" | "title",
  env: Environment,
): ResolvedModel {
  const selection = environmentSelection(env, useCase === "title" ? "TITLE" : "CHAT");

  return {
    model,
    provider: selection?.provider ?? "openai",
    modelName: selection?.model ?? "test-model",
    source: "deployment",
    secret: null,
    redactions: [],
  };
}

export async function chatModelFor(
  deps: Resolved,
  organizationId: string,
): Promise<ResolvedModel | null> {
  if (deps.model !== undefined) {
    return deps.model === null ? null : injectedModel(deps.model, "chat", deps.env);
  }

  return resolveChatModelForOrganization({
    organizationId,
    secrets: deps.secrets,
    env: deps.env,
  });
}

export async function titleModelFor(
  deps: Resolved,
  organizationId: string,
): Promise<ResolvedModel | null> {
  if (deps.titleModel !== undefined) {
    return deps.titleModel === null ? null : injectedModel(deps.titleModel, "title", deps.env);
  }

  const fallback =
    deps.model !== undefined && deps.model !== null
      ? injectedModel(deps.model, "chat", deps.env)
      : undefined;

  return resolveTitleModelForOrganization({
    organizationId,
    secrets: deps.secrets,
    env: deps.env,
    ...(fallback === undefined ? {} : { fallback }),
  });
}

export function modelCallbacks(
  deps: Resolved,
  run: AgentRun,
  resolvedModel: ResolvedModel,
  useCase: "chat" | "title",
) {
  return {
    redactions: resolvedModel.redactions,
    onModelCall: (call: ModelCallResult) => {
      if (deps.usage === null) return;

      void deps.usage
        .append({
          organizationId: run.organizationId,
          memberId: run.memberId,
          conversationId: run.conversationId,
          runId: useCase === "chat" ? run.id : null,
          messageId: useCase === "chat" ? run.messageId : null,
          useCase,
          provider: resolvedModel.provider,
          model: resolvedModel.modelName,
          modelSource: resolvedModel.source,
          inputTokens: call.inputTokens,
          outputTokens: call.outputTokens,
          cachedTokens: call.cachedTokens,
          latencyMs: call.latencyMs,
          status: call.status,
          errorReason: call.errorReason,
          createdAt: deps.now(),
        })
        .catch((error: unknown) => {
          console.error(
            "[agent] the usage event did not save",
            sanitizeErrorReason(error, resolvedModel.redactions),
          );
        });
    },
    onModelFailure: async (reason: string) => {
      if (
        resolvedModel.source !== "organization" ||
        resolvedModel.secret === null ||
        deps.secrets === null
      ) {
        return;
      }

      await deps.secrets.recordFailure({
        organizationId: resolvedModel.secret.organizationId,
        useCase: resolvedModel.secret.useCase,
        reason,
        at: deps.now(),
      });
    },
  };
}
