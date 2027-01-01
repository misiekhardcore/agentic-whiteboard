import type { CallbackManagerForLLMRun } from "@langchain/core/callbacks/manager";
import { AIMessage, AIMessageChunk, HumanMessage, isToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { ChatGenerationChunk } from "@langchain/core/outputs";
import { MemorySaver } from "@langchain/langgraph";
import { preparedCall } from "@v2/capabilities";
import type { Outcome } from "@v2/contracts";
import type { UIMessageChunk } from "ai";
import { describe, expect, expectTypeOf, it } from "vitest";

import { ScriptedChatModel, updatePlanReply } from "../test-support/scripted-model";

import { readCheckpoint, runAgentTurn, streamAgentTurn } from "./graph";
import type {
  AgentGraphDependencies,
  AgentOutcome,
  AgentTurnSettled,
  AuthorityVerdict,
} from "./graph";
import { updatePlanTool } from "./plan";
import type { AgentRunContext, ToolCall, ToolCatalog, ToolResult } from "./tools";
import { toolDefinitionOf } from "./wire";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "conversation-1",
  messageId: "message-1",
  workspaceId: "ws-1",
  organizationId: "org-1",
  memberId: "member-1",
  userId: "user-ada",
};

function catalog(result: ToolResult = { ok: true, output: { revision: "rev-1", blocks: [] } }) {
  const executed: { call: ToolCall; run: AgentRunContext }[] = [];

  const port: ToolCatalog = {
    definitions: () => [
      {
        type: "function" as const,
        function: {
          name: "doc_read",
          description: "Read the document.",
          parameters: { type: "object", properties: { view: { type: "object" } } },
        },
      },
      toolDefinitionOf(updatePlanTool),
    ],
    prepare: (call) =>
      Promise.resolve({
        kind: "ready" as const,
        prepared: {
          toolCallId: call.id,
          name: call.name,
          args: call.args as Record<string, unknown>,
          authorization: preparedCall(call.args, undefined),
          call: {
            authorize: () => Promise.resolve(preparedCall(call.args, undefined)),
            invoke: () => Promise.resolve({ ok: true }),
          },
          description: "Read the document.",
          approval: null,
        },
      }),
    execute: (prepared, context) => {
      executed.push({
        call: { id: prepared.toolCallId, name: prepared.name, args: prepared.args },
        run: context,
      });
      return Promise.resolve(result);
    },
    availability: () => Promise.resolve({ available: true }),
    commit: () => Promise.reject(new Error("commit was not expected")),
  };

  return { port, executed };
}

function scriptedAuthority() {
  let verdict: AuthorityVerdict = { ok: true };
  let checks = 0;

  return {
    authority: {
      check: () => {
        checks += 1;
        return Promise.resolve(verdict);
      },
    },
    refuse(answer: AuthorityVerdict) {
      verdict = answer;
    },
    checks: () => checks,
  };
}

function dependencies(
  model: ScriptedChatModel,
  overrides: Partial<AgentGraphDependencies> = {},
): AgentGraphDependencies {
  return {
    model,
    catalog: catalog().port,
    authority: scriptedAuthority().authority,
    checkpointer: new MemorySaver(),
    run,
    ...overrides,
  };
}

type UiTurn = {
  chunks: UIMessageChunk[];
  settled: AgentTurnSettled;
};

const partTypes = new Set([
  "reasoning-start",
  "reasoning-delta",
  "reasoning-end",
  "text-start",
  "text-delta",
  "text-end",
]);

function contentChunks(chunks: readonly UIMessageChunk[]): UIMessageChunk[] {
  return chunks.filter((chunk) => partTypes.has(chunk.type));
}

async function streamedTurn(
  deps: AgentGraphDependencies,
  text: string,
  onChunk?: (chunk: UIMessageChunk) => void,
): Promise<UiTurn> {
  const turn = await streamAgentTurn(deps, text);
  const reader = turn.stream.getReader();
  const chunks: UIMessageChunk[] = [];

  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    chunks.push(next.value);
    onChunk?.(next.value);
  }

  return { chunks, settled: await turn.result };
}

async function uiTurn(
  deps: AgentGraphDependencies,
  text: string,
): Promise<{ chunks: UIMessageChunk[]; outcome: AgentOutcome }> {
  const { chunks, settled } = await streamedTurn(deps, text);
  if (!settled.ok) throw settled.error;
  return { chunks, outcome: settled.outcome };
}

function newToken(
  runManager: CallbackManagerForLLMRun | undefined,
  chunk: ChatGenerationChunk,
  text: string,
): Promise<void> | undefined {
  return runManager?.handleLLMNewToken(text, undefined, undefined, undefined, undefined, {
    chunk,
  });
}

describe("the agent graph", () => {
  it("spells authority and settled turn answers as outcomes", () => {
    expectTypeOf<AuthorityVerdict>().toEqualTypeOf<
      Outcome<Record<string, unknown>, { status: "stopped" | "aborted"; reason: string }>
    >();
    expectTypeOf<AgentTurnSettled>().toEqualTypeOf<
      Outcome<{ outcome: AgentOutcome }, { error: unknown }>
    >();
  });

  it("answers from the document, with the read shown as a tool call", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Read plan", ["Read the document"]),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-1",
            name: "doc_read",
            args: { workspaceId: "ws-1", view: { kind: "outline" } },
          },
        ],
      }),
      new AIMessage("The document says hello."),
    ]);
    const { port, executed } = catalog({
      ok: true,
      output: {
        revision: "rev-1",
        blocks: [{ id: "block-1", kind: "paragraph", level: null, text: "Hello" }],
      },
    });
    const deps = dependencies(model, { catalog: port });

    const { chunks, outcome } = await uiTurn(deps, "What does the document say?");

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(3);

    const secondCallTools = model.boundTools[1];
    if (secondCallTools === undefined) {
      throw new Error("The model did not bind tools on the second call.");
    }

    expect(secondCallTools.map((tool) => tool.function.name)).toEqual(["doc_read", "update_plan"]);
    expect(secondCallTools[0]).toMatchObject({
      function: { name: "doc_read", description: "Read the document." },
    });
    expect(executed).toEqual([
      {
        call: {
          id: "call-1",
          name: "doc_read",
          args: { workspaceId: "ws-1", view: { kind: "outline" } },
        },
        run,
      },
    ]);

    expect(chunks).toContainEqual({
      type: "tool-input-available",
      toolCallId: "call-1",
      toolName: "doc_read",
      input: { workspaceId: "ws-1", view: { kind: "outline" } },
      dynamic: true,
    });
    expect(chunks).toContainEqual({
      type: "tool-output-available",
      toolCallId: "call-1",
      output: {
        revision: "rev-1",
        blocks: [{ id: "block-1", kind: "paragraph", level: null, text: "Hello" }],
      },
    });
    expect(chunks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "text-delta", delta: "The document says hello." }),
      ]),
    );

    const transcript = await readCheckpoint(deps);
    expect(transcript.map((message) => message.getType())).toEqual([
      "human",
      "ai",
      "tool",
      "ai",
      "tool",
      "ai",
    ]);
  });

  it("streams a failed tool with its human error text", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Read plan", ["Read the document"]),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-1",
            name: "doc_read",
            args: { workspaceId: "ws-1", view: { kind: "outline" } },
          },
        ],
      }),
      new AIMessage("The document could not be read."),
    ]);
    const { port } = catalog({
      ok: false,
      output: {
        ok: false,
        code: "unavailable",
        error: "The document service is not answering.",
      },
    });

    const { chunks } = await uiTurn(dependencies(model, { catalog: port }), "Read it.");

    expect(chunks).toContainEqual({
      type: "tool-output-error",
      toolCallId: "call-1",
      errorText: "The document service is not answering.",
    });
  });

  it("keeps the board's records out of the model's transcript", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Draw plan", ["Add a card"]),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "canvas_create", args: { shapes: [] } }],
      }),
      new AIMessage("Drawn."),
    ]);
    const records = {
      shapes: [{ id: "shape:card-1", type: "geo" }],
      bindings: [],
      remove: [],
    };
    const { port } = catalog({
      ok: true,
      output: {
        revision: "rev-2",
        applied: 1,
        mode: "client",
        shapeIds: ["shape:card-1"],
        records,
      },
    });
    const deps = dependencies(model, { catalog: port });

    const { chunks } = await uiTurn(deps, "Add a card.");

    const thirdCall = model.calls[2];
    if (thirdCall === undefined) {
      throw new Error("The model did not make a third call.");
    }

    const toolMessage = thirdCall.messages
      .filter(isToolMessage)
      .find((message) => message.tool_call_id === "call-1");
    expect(toolMessage?.content).toContain("shape:card-1");
    expect(toolMessage?.content).not.toContain("records");

    expect(JSON.stringify(chunks)).toContain('"records"');
    expect(JSON.stringify(chunks)).toContain("shape:card-1");
  });

  it("streams the model's thinking before the answer it produces", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Answer plan", ["Answer the question"]),
      new AIMessage({
        content: "The document says hello.",
        additional_kwargs: { reasoning_content: "I should read the document." },
        response_metadata: { model_provider: "openrouter" },
      }),
    ]);
    const deps = dependencies(model);

    const { chunks } = await uiTurn(deps, "What does the document say?");
    const parts = contentChunks(chunks);

    expect(parts.map((chunk) => chunk.type)).toEqual([
      "reasoning-start",
      "reasoning-delta",
      "reasoning-end",
      "text-start",
      "text-delta",
      "text-end",
    ]);
    expect(parts[1]).toMatchObject({
      type: "reasoning-delta",
      delta: "I should read the document.",
    });
    expect(parts[4]).toMatchObject({ type: "text-delta", delta: "The document says hello." });
  });

  it("sends the answer to the panel as the model streams it", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    class StreamingModel extends ScriptedChatModel {
      constructor() {
        super([updatePlanReply("Answer plan", ["Answer the question"])]);
      }

      override async *_streamResponseChunks(
        messages: BaseMessage[],
        options?: { signal?: AbortSignal },
        runManager?: CallbackManagerForLLMRun,
      ): AsyncGenerator<ChatGenerationChunk> {
        if (this.calls.length !== 1) {
          yield* super._streamResponseChunks(messages, options, runManager);
          return;
        }
        this.calls.push({ messages, signal: options?.signal });

        const first = new ChatGenerationChunk({
          message: new AIMessageChunk({ content: "The doc" }),
          text: "The doc",
        });
        yield first;
        await newToken(runManager, first, "The doc");
        await gate;

        const second = new ChatGenerationChunk({
          message: new AIMessageChunk({ content: " says hi." }),
          text: " says hi.",
        });
        yield second;
        await newToken(runManager, second, " says hi.");
      }
    }

    let announce!: () => void;
    const streamed = new Promise<void>((resolve) => {
      announce = resolve;
    });
    const deps = dependencies(new StreamingModel());
    const turn = await streamAgentTurn(deps, "What does the document say?");
    const reader = turn.stream.getReader();
    const chunks: UIMessageChunk[] = [];
    const collect = (async () => {
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        chunks.push(next.value);
        if (next.value.type === "text-delta") announce();
      }
      return turn.result;
    })();

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        streamed,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(
            () => reject(new Error("the answer waited for the whole stream")),
            500,
          );
        }),
      ]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      release();
    }

    const settled = await collect;
    expect(settled).toEqual({ ok: true, outcome: { status: "idle" } });
    const deltas = chunks.filter(
      (chunk): chunk is Extract<UIMessageChunk, { type: "text-delta" }> =>
        chunk.type === "text-delta",
    );
    expect(deltas.slice(0, 2).map((chunk) => chunk.delta)).toEqual(["The doc", " says hi."]);
    expect(new Set(deltas.slice(0, 2).map((chunk) => chunk.id)).size).toBe(1);
    expect(deltas[0]?.id.length).toBeGreaterThan(0);
    expect(deltas.map((chunk) => chunk.delta).join("")).toBe("The doc says hi.");
  });

  it("closes an open text part when the model stream fails mid-answer", async () => {
    let fail!: () => void;
    const gate = new Promise<void>((resolve) => {
      fail = resolve;
    });

    class FailingModel extends ScriptedChatModel {
      constructor() {
        super([updatePlanReply("Answer plan", ["Answer the question"])]);
      }

      override async *_streamResponseChunks(
        messages: BaseMessage[],
        options?: { signal?: AbortSignal },
        runManager?: CallbackManagerForLLMRun,
      ): AsyncGenerator<ChatGenerationChunk> {
        if (this.calls.length !== 1) {
          yield* super._streamResponseChunks(messages, options, runManager);
          return;
        }
        this.calls.push({ messages, signal: options?.signal });

        const first = new ChatGenerationChunk({
          message: new AIMessageChunk({ content: "Half an" }),
          text: "Half an",
        });
        yield first;
        await newToken(runManager, first, "Half an");
        await gate;
        throw new Error("the provider dropped the stream");
      }
    }

    let announce!: () => void;
    const shown = new Promise<void>((resolve) => {
      announce = resolve;
    });
    const deps = dependencies(new FailingModel());
    const turn = await streamAgentTurn(deps, "What does the document say?");
    const reader = turn.stream.getReader();
    const chunks: UIMessageChunk[] = [];
    const collect = (async () => {
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        chunks.push(next.value);
        if (next.value.type === "text-delta") announce();
      }
      return turn.result;
    })();

    await shown;
    fail();

    const settled = await collect;
    expect(settled.ok).toBe(false);
    if (settled.ok) throw new Error("the turn should fail");
    expect(settled.error).toHaveProperty("message", "the provider dropped the stream");
    expect(contentChunks(chunks).map((chunk) => chunk.type)).toEqual([
      "text-start",
      "text-delta",
      "text-end",
    ]);
    expect(chunks.some((chunk) => chunk.type === "error")).toBe(false);
  });

  it("sends no reasoning parts for a model that sends none", async () => {
    const deps = dependencies(
      new ScriptedChatModel([
        updatePlanReply("Answer plan", ["Answer the question"]),
        new AIMessage("Hello."),
      ]),
    );

    const { chunks } = await uiTurn(deps, "Hi.");

    expect(chunks.filter((chunk) => chunk.type.startsWith("reasoning"))).toEqual([]);
  });

  it("keeps the stream's own start and finish out and leaves step parts to the adapter", async () => {
    const deps = dependencies(
      new ScriptedChatModel([
        updatePlanReply("Answer plan", ["Answer the question"]),
        new AIMessage("Hello."),
      ]),
    );

    const { chunks } = await uiTurn(deps, "Hi.");
    const types = chunks.map((chunk) => chunk.type);

    expect(types).not.toContain("start");
    expect(types).not.toContain("finish");
    expect(types).toEqual(expect.arrayContaining(["start-step", "finish-step"]));
  });

  it("records the token usage of every model call", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Answer plan", ["Answer the question"]),
      new AIMessage({
        content: "Hello.",
        usage_metadata: { input_tokens: 12, output_tokens: 5, total_tokens: 17 },
      }),
    ]);
    const usages: { inputTokens: number; outputTokens: number }[] = [];

    await runAgentTurn(dependencies(model, { onUsage: (usage) => usages.push(usage) }), "Hi.");

    expect(usages).toEqual([{ inputTokens: 12, outputTokens: 5 }]);
  });

  it.each([
    [
      "snake case input and output",
      { usage: { input_tokens: 21, output_tokens: 7, total_tokens: 28 } },
      { inputTokens: 21, outputTokens: 7 },
    ],
    [
      "prompt and completion tokens",
      { tokenUsage: { prompt_tokens: 18, completion_tokens: 6 } },
      { inputTokens: 18, outputTokens: 6 },
    ],
    [
      "camel case token usage",
      { tokenUsage: { inputTokens: 14, outputTokens: 4 } },
      { inputTokens: 14, outputTokens: 4 },
    ],
  ])("records the usage a streamed response reports as %s", async (_name, metadata, expected) => {
    const model = new ScriptedChatModel([
      updatePlanReply("Answer plan", ["Answer the question"]),
      new AIMessage({ content: "Hello.", response_metadata: metadata }),
    ]);
    const usages: { inputTokens: number; outputTokens: number }[] = [];

    await runAgentTurn(dependencies(model, { onUsage: (usage) => usages.push(usage) }), "Hi.");

    expect(usages).toEqual([expected]);
  });

  it("ignores malformed provider usage metadata", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Answer plan", ["Answer the question"]),
      new AIMessage({
        content: "Hello.",
        response_metadata: { usage: { input_tokens: "many", output_tokens: 7 } },
      }),
    ]);
    const usages: { inputTokens: number; outputTokens: number }[] = [];

    await runAgentTurn(dependencies(model, { onUsage: (usage) => usages.push(usage) }), "Hi.");

    expect(usages).toEqual([]);
  });

  it("carries the thread's history from the checkpoint into the next turn", async () => {
    const checkpointer = new MemorySaver();
    const first = dependencies(
      new ScriptedChatModel([
        updatePlanReply("First plan", ["Answer the question"]),
        new AIMessage("A product brief."),
      ]),
      { checkpointer },
    );

    await runAgentTurn(first, "What is this?");

    const second = new ScriptedChatModel([
      updatePlanReply("Second plan", ["Answer the question"]),
      new AIMessage("It is still a product brief."),
    ]);
    await runAgentTurn(
      dependencies(second, { checkpointer, run: { ...run, messageId: "message-2" } }),
      "And now?",
    );

    expect(second.calls[0]?.messages.map((message) => message.getType())).toEqual([
      "system",
      "human",
      "ai",
      "tool",
      "ai",
      "human",
    ]);
    expect(second.calls[0]?.messages.at(-1)).toBeInstanceOf(HumanMessage);
  });

  it("aborts at the next model call when the person can no longer act", async () => {
    const model = new ScriptedChatModel([new AIMessage("Never reached.")]);
    const authority = scriptedAuthority();
    authority.refuse({ ok: false, status: "aborted", reason: "membership-removed" });

    const outcome = await runAgentTurn(
      dependencies(model, { authority: authority.authority }),
      "Read the document.",
    );

    expect(outcome).toEqual({ status: "aborted", reason: "membership-removed" });
    expect(model.calls).toHaveLength(0);
  });

  it("aborts a read-only tool under the same check, before it runs", async () => {
    const model = new ScriptedChatModel([updatePlanReply("Read plan", ["Read the document"])]);
    const { port, executed } = catalog();
    const authority = scriptedAuthority();
    let checks = 0;
    const authorityPort = {
      check: () => {
        checks += 1;
        return Promise.resolve<AuthorityVerdict>(
          checks <= 2
            ? { ok: true }
            : { ok: false, status: "aborted", reason: "membership-removed" },
        );
      },
    };

    const outcome = await runAgentTurn(
      dependencies(model, { catalog: port, authority: authorityPort }),
      "Read the document.",
    );

    expect(authority.checks()).toBe(0);
    expect(outcome).toEqual({ status: "aborted", reason: "membership-removed" });
    expect(executed).toHaveLength(0);
  });

  it("stops where it is when the person stops the run", async () => {
    const model = new ScriptedChatModel([new AIMessage("Unused.")]);
    const authority = scriptedAuthority();
    authority.refuse({ ok: false, status: "stopped", reason: "stopped-by-person" });

    const outcome = await runAgentTurn(
      dependencies(model, { authority: authority.authority }),
      "Answer slowly.",
    );

    expect(outcome).toEqual({ status: "stopped", reason: "stopped-by-person" });
    expect(model.calls).toHaveLength(0);
  });

  it("closes a tool call left without a result before the next model call", async () => {
    const checkpointer = new MemorySaver();
    let checks = 0;
    const crashing = dependencies(
      new ScriptedChatModel([
        new AIMessage({
          content: "",
          tool_calls: [
            {
              id: "call-orphan",
              name: "doc_read",
              args: { workspaceId: "ws-1", view: { kind: "outline" } },
            },
          ],
        }),
      ]),
      {
        checkpointer,
        authority: {
          check: () => {
            checks += 1;
            return Promise.resolve<AuthorityVerdict>(
              checks <= 1
                ? { ok: true }
                : { ok: false, status: "aborted", reason: "membership-removed" },
            );
          },
        },
      },
    );
    await runAgentTurn(crashing, "Read the document.");

    const next = new ScriptedChatModel([new AIMessage("Here it is.")]);
    await runAgentTurn(dependencies(next, { checkpointer }), "Try again.");

    const shown = next.calls[0]?.messages ?? [];
    const cancelled = shown.find(isToolMessage);

    expect(cancelled?.content).toContain("cancelled");
    expect(cancelled?.tool_call_id).toBe("call-orphan");
  });

  it("cancels an in-flight model call through the run's abort signal", async () => {
    const controller = new AbortController();
    const model = new ScriptedChatModel([new AIMessage("Never reached.")]);
    controller.abort();

    await expect(
      runAgentTurn(dependencies(model, { signal: controller.signal }), "Answer."),
    ).rejects.toThrow();
  });

  it("sends the transcript as it stands, however long it grew", async () => {
    const checkpointer = new MemorySaver();
    const long = "x".repeat(20_000);
    const first = dependencies(
      new ScriptedChatModel([
        updatePlanReply("First plan", ["Answer the question"]),
        new AIMessage(long),
      ]),
      { checkpointer },
    );

    await runAgentTurn(first, "First.");

    const second = new ScriptedChatModel([
      updatePlanReply("Second plan", ["Answer the question"]),
      new AIMessage("Third."),
    ]);
    await runAgentTurn(dependencies(second, { checkpointer }), "Third.");

    const shown = second.calls[0]?.messages ?? [];

    expect(
      shown.filter((message) => message.content === long),
      "the earlier answer reaches the model whole",
    ).toHaveLength(1);
    expect(JSON.stringify(shown)).not.toContain("truncated");
  });
});

describe("the agent graph's step limit", () => {
  it("keeps going past the runtime's default limit", async () => {
    const rounds = 30;
    const model = new ScriptedChatModel([
      updatePlanReply("Read plan", ["Read it until you are sure"]),
      ...Array.from(
        { length: rounds },
        (_, index) =>
          new AIMessage({
            content: "",
            tool_calls: [
              {
                id: `call-${index}`,
                name: "doc_read",
                args: { workspaceId: "ws-1", view: { kind: "outline" } },
              },
            ],
          }),
      ),
      new AIMessage("Done after many reads."),
    ]);
    const deps = dependencies(model);

    const outcome = await runAgentTurn(deps, "Read it until you are sure.");

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(rounds + 2);
  });
});
