import type { BaseMessage } from "@langchain/core/messages";
import { AIMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { MemorySaver } from "@langchain/langgraph";
import { tool } from "langchain/tools";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import type { ModelCall } from "../test-support/scripted-model";
import { classified, ScriptedChatModel } from "../test-support/scripted-model";

import { runAgentTurn } from "./graph";
import type { AgentGraphDependencies } from "./graph";
import { CHARS_PER_TOKEN, estimateTokens } from "./messages";
import type { AgentRunContext, ToolCatalog } from "./tools";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "conversation-1",
  messageId: "message-1",
  workspaceId: "ws-1",
  accountId: "account-1",
  requestedByUserId: "user-ada",
};

const body = (tokens: number) => "x".repeat(Math.ceil(tokens * CHARS_PER_TOKEN));

function catalog(description = "Read the document."): ToolCatalog {
  const definitions = [
    tool({
      name: "doc.read",
      description,
      schema: z.object({ view: z.object({ kind: z.string() }) }),
    }),
  ];

  return {
    definitions: () => definitions,
    prepare: () => Promise.reject(new Error("prepare was not expected")),
    execute: () => Promise.reject(new Error("execute was not expected")),
    commit: () => Promise.reject(new Error("commit was not expected")),
  };
}

function dependencies(
  model: ScriptedChatModel,
  overrides: Partial<AgentGraphDependencies> = {},
): AgentGraphDependencies {
  return {
    model,
    catalog: catalog(),
    authority: { check: () => Promise.resolve({ ok: true }) },
    checkpointer: new MemorySaver(),
    run,
    ...overrides,
  };
}

function tokensOf(call: ModelCall): number {
  return call.messages.reduce((total, message) => total + estimateTokens(message), 0);
}

function sizeError(): Error {
  return Object.assign(
    new Error(
      "Request too large for model `llama-3.3-70b-versatile` in on tokens per minute (TPM): " +
        "Limit 8000, Requested 8612, please reduce your message size and try again.",
    ),
    { status: 413 },
  );
}

class RefusingModel extends ScriptedChatModel {
  refusals = 0;

  constructor(
    private readonly refusalsBeforeAnswer: number,
    replies: AIMessage[],
  ) {
    super(replies);
  }

  override _generate(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
  ): Promise<ChatResult> {
    if (messages.length > 2 && this.refusals < this.refusalsBeforeAnswer) {
      this.refusals += 1;
      this.calls.push({ messages, signal: options?.signal });
      return Promise.reject(sizeError());
    }

    return super._generate(messages, options);
  }
}

class RateLimitedModel extends ScriptedChatModel {
  constructor(
    private readonly refusal: string,
    replies: AIMessage[],
  ) {
    super(replies);
  }

  override _generate(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
  ): Promise<ChatResult> {
    if (messages.length > 2) {
      this.calls.push({ messages, signal: options?.signal });
      return Promise.reject(Object.assign(new Error(this.refusal), { status: 429 }));
    }

    return super._generate(messages, options);
  }
}

class BrokenModel extends ScriptedChatModel {
  override _generate(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
  ): Promise<ChatResult> {
    this.calls.push({ messages, signal: options?.signal });
    return Promise.reject(new Error("Invalid API key"));
  }
}

async function withHistory(tokens: number, overrides: Partial<AgentGraphDependencies> = {}) {
  const checkpointer = new MemorySaver();

  await runAgentTurn(
    dependencies(new ScriptedChatModel(classified("content", new AIMessage(body(tokens)))), {
      checkpointer,
      ...overrides,
    }),
    "First.",
  );

  return checkpointer;
}

describe("the request budget", () => {
  it("reserves the system prompt and the bound tools from the request budget", async () => {
    const bigSchema = "d".repeat(1_400);
    const checkpointer = await withHistory(900, { catalog: catalog(bigSchema) });

    const second = new ScriptedChatModel(classified("content", new AIMessage("Ok.")));
    await runAgentTurn(
      dependencies(second, {
        checkpointer,
        catalog: catalog(bigSchema),
        requestTokens: 1_200,
        run: { ...run, messageId: "message-2" },
      }),
      "Second.",
    );

    const shown = (second.calls[1]?.messages ?? []).filter(
      (message) => message.getType() !== "system",
    );

    expect(shown).toHaveLength(1);
    expect(
      shown.reduce((total, message) => total + estimateTokens(message), 0),
    ).toBeLessThanOrEqual(120);
  });

  it("retries once with half the budget when the provider refuses the size", async () => {
    const checkpointer = await withHistory(1_200);

    const model = new RefusingModel(1, classified("content", new AIMessage("Ok.")));
    const outcome = await runAgentTurn(
      dependencies(model, {
        checkpointer,
        requestTokens: 2_000,
        run: { ...run, messageId: "message-2" },
      }),
      "Second.",
    );

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(3);
    expect(tokensOf(model.calls[2]!)).toBeLessThan(tokensOf(model.calls[1]!));
  });

  it("ends the turn as conversation-too-long when the retry is refused too", async () => {
    const checkpointer = await withHistory(1_200);
    const model = new RefusingModel(2, classified("content", new AIMessage("Never reached.")));

    const outcome = await runAgentTurn(
      dependencies(model, { checkpointer, run: { ...run, messageId: "message-2" } }),
      "Second.",
    );

    expect(outcome).toEqual({ status: "failed", reason: "conversation-too-long" });
    expect(model.calls).toHaveLength(3);
  });

  it("does not retry an error that is not about a provider limit", async () => {
    const model = new BrokenModel([]);

    await expect(runAgentTurn(dependencies(model), "Read the document.")).rejects.toThrow(
      "Invalid API key",
    );
    expect(model.calls).toHaveLength(1);
  });

  it("ends a rate-limited turn without halving a request that is already small", async () => {
    const checkpointer = await withHistory(400);
    const model = new RateLimitedModel(
      "Rate limit reached for model `llama-3.3-70b-versatile` in organization `org_x` on tokens per minute (TPM): Limit 8000, Used 7900, Requested 420.",
      classified("content", new AIMessage("Never reached.")),
    );

    const outcome = await runAgentTurn(
      dependencies(model, { checkpointer, run: { ...run, messageId: "message-2" } }),
      "Second.",
    );

    expect(outcome).toEqual({ status: "failed", reason: "model-rate-limited" });
    expect(model.calls).toHaveLength(2);
  });
});
