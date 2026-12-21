import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import type { BaseMessage } from "@langchain/core/messages";
import { AIMessage, AIMessageChunk } from "@langchain/core/messages";
import { ChatGenerationChunk, type ChatResult } from "@langchain/core/outputs";
import { MemorySaver } from "@langchain/langgraph";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel, updatePlanReply } from "../test-support/scripted-model";

import { rateLimitDelayMs, runAgentTurn, streamAgentTurn } from "./graph";
import type { AgentGraphDependencies } from "./graph";
import type { ModelCallResult } from "./model-usage";
import type { AgentRunContext, ToolCatalog } from "./tools";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "conversation-1",
  messageId: "message-1",
  workspaceId: "ws-1",
  organizationId: "org-1",
  memberId: "member-1",
  requestedByUserId: "user-ada",
};

const catalog: ToolCatalog = {
  definitions: () => [],
  prepare: () => Promise.reject(new Error("prepare was not expected")),
  execute: () => Promise.reject(new Error("execute was not expected")),
  availability: () => Promise.resolve({ available: true }),
  commit: () => Promise.reject(new Error("commit was not expected")),
};

function dependencies(
  model: ScriptedChatModel,
  overrides: Partial<AgentGraphDependencies> = {},
): AgentGraphDependencies {
  return {
    model,
    catalog,
    authority: { check: () => Promise.resolve({ ok: true }) },
    checkpointer: new MemorySaver(),
    run,
    ...overrides,
  };
}

function waitRecorder() {
  const waits: number[] = [];

  return {
    waits,
    pause: (ms: number) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
}

function rateLimited(seconds: number | null): Error {
  return Object.assign(
    new Error(
      "Rate limit reached for model `openai/gpt-oss-120b` on tokens per minute (TPM): " +
        "Limit 8000, Used 6918, Requested 2738.",
    ),
    {
      status: 429,
      headers:
        seconds === null
          ? new Headers()
          : new Headers({ "retry-after": String(seconds), "x-ratelimit-limit-tokens": "8000" }),
    },
  );
}

class PacedModel extends ScriptedChatModel {
  private readonly refusals: (number | null)[];

  constructor(refusals: (number | null)[], replies: AIMessage[]) {
    super(replies);
    this.refusals = [...refusals];
  }

  override _generate(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
  ): Promise<ChatResult> {
    const next = this.refusals.shift();

    if (next !== undefined) {
      this.calls.push({ messages, signal: options?.signal });
      return Promise.reject(rateLimited(next));
    }

    return super._generate(messages, options);
  }
}

class SpokeThenLimitedModel extends ScriptedChatModel {
  constructor() {
    super([]);
  }

  override async *_streamResponseChunks(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
    runManager?: CallbackManagerForLLMRun,
  ): AsyncGenerator<ChatGenerationChunk> {
    this.calls.push({ messages, signal: options?.signal });

    const chunk = new ChatGenerationChunk({
      message: new AIMessageChunk({ content: "Half an" }),
      text: "Half an",
    });
    yield chunk;
    await runManager?.handleLLMNewToken("Half an", undefined, undefined, undefined, undefined, {
      chunk,
    });
    throw rateLimited(5);
  }
}

class TooLargeModel extends ScriptedChatModel {
  override _generate(
    messages: BaseMessage[],
    options?: { signal?: AbortSignal },
  ): Promise<ChatResult> {
    this.calls.push({ messages, signal: options?.signal });
    return Promise.reject(
      Object.assign(new Error("Request too large for model `openai/gpt-oss-120b`."), {
        status: 413,
      }),
    );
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

describe("a model at its rate limit", () => {
  it("waits out the window and finishes the turn", async () => {
    const model = new PacedModel(
      [13],
      [updatePlanReply("Draw plan", ["Draw the card"]), new AIMessage("Drawn.")],
    );
    const recorder = waitRecorder();

    const outcome = await runAgentTurn(dependencies(model, { pause: recorder.pause }), "Draw.");

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(3);
    expect(recorder.waits).toEqual([13_000]);
  });

  it("gives up as model-rate-limited once the waits are spent", async () => {
    const model = new PacedModel([5, 5, 5, 5], [new AIMessage("Never reached.")]);
    const recorder = waitRecorder();

    const outcome = await runAgentTurn(
      dependencies(model, { rateLimitWaits: 2, pause: recorder.pause }),
      "Draw.",
    );

    expect(outcome).toEqual({ status: "failed", reason: "model-rate-limited" });
    expect(model.calls).toHaveLength(3);
    expect(recorder.waits).toEqual([5_000, 5_000]);
  });

  it("ends the turn instead of waiting out a window longer than a minute", async () => {
    const model = new PacedModel([780], [new AIMessage("Never reached.")]);
    const recorder = waitRecorder();

    const outcome = await runAgentTurn(dependencies(model, { pause: recorder.pause }), "Draw.");

    expect(outcome).toEqual({ status: "failed", reason: "model-rate-limited" });
    expect(model.calls).toHaveLength(1);
    expect(recorder.waits).toEqual([]);
  });

  it("sends the turn as it stands, without shrinking the request", async () => {
    const model = new PacedModel([5, null], [new AIMessage("Never reached.")]);
    const recorder = waitRecorder();

    await runAgentTurn(dependencies(model, { rateLimitWaits: 1, pause: recorder.pause }), "Draw.");

    expect(new Set(model.calls.map((call) => JSON.stringify(call.messages))).size).toBe(1);
  });

  it("does not wait or retry after the model has shown text", async () => {
    const model = new SpokeThenLimitedModel();
    const recorder = waitRecorder();

    const turn = await streamAgentTurn(dependencies(model, { pause: recorder.pause }), "Draw.");
    const reader = turn.stream.getReader();
    for (;;) {
      const { done } = await reader.read();
      if (done) break;
    }
    const settled = await turn.result;

    expect(model.calls).toHaveLength(1);
    expect(recorder.waits).toEqual([]);
    expect(settled.ok).toBe(false);
  });

  it("records a rate limit that arrives after the model has shown text", async () => {
    const model = new SpokeThenLimitedModel();
    const recorder = waitRecorder();
    const calls: ModelCallResult[] = [];
    const failures: string[] = [];

    const turn = await streamAgentTurn(
      dependencies(model, {
        pause: recorder.pause,
        onModelCall: (call) => calls.push(call),
        onModelFailure: (reason) => {
          failures.push(reason);
        },
      }),
      "Draw.",
    );
    const reader = turn.stream.getReader();
    for (;;) {
      const { done } = await reader.read();
      if (done) break;
    }
    const settled = await turn.result;

    expect(settled.ok).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.status).toBe("rate_limited");
    expect(typeof calls[0]?.errorReason).toBe("string");
    expect(failures).toEqual(["model-rate-limited"]);
  });
});

describe("a provider refusal that is not a rate limit", () => {
  it("ends a request the provider says is too large", async () => {
    const model = new TooLargeModel([]);

    const outcome = await runAgentTurn(dependencies(model), "Draw.");

    expect(outcome).toEqual({ status: "failed", reason: "conversation-too-long" });
    expect(model.calls).toHaveLength(1);
  });

  it("does not retry an error that is not about a provider limit", async () => {
    const model = new BrokenModel([]);

    await expect(runAgentTurn(dependencies(model), "Draw.")).rejects.toThrow("Invalid API key");
    expect(model.calls).toHaveLength(1);
  });
});

describe("the wait a rate limit asks for", () => {
  it("takes the provider's retry-after ahead of the hint in its message", () => {
    const refusal = Object.assign(rateLimited(13), {
      message: "Please try again in 12.42s. Need more tokens?",
    });

    expect(rateLimitDelayMs(refusal)).toBe(13_000);
  });

  it("reads the reset header when there is no retry-after", () => {
    const refusal = Object.assign(new Error("Rate limit reached."), {
      status: 429,
      headers: new Headers({ "x-ratelimit-reset-tokens": "51.885s" }),
    });

    expect(rateLimitDelayMs(refusal)).toBe(51_885);
  });

  it("reads the wait out of the refusal's message when it carries no header", () => {
    const refusal = Object.assign(
      new Error(
        "Rate limit reached for model `openai/gpt-oss-120b` on tokens per minute (TPM): " +
          "Limit 8000, Used 6918, Requested 2738. Please try again in 12.42s.",
      ),
      { status: 429 },
    );

    expect(rateLimitDelayMs(refusal)).toBe(12_420);
  });

  it("has no wait to read from an error that is not a rate limit", () => {
    expect(rateLimitDelayMs(new Error("Invalid API key"))).toBeNull();
  });
});
