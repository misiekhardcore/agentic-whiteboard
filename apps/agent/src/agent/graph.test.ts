import type { AgentUiEvent } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { runAgentTurn } from "./graph";
import type {
  AgentRunContext,
  ChatMessage,
  ModelEvent,
  ModelPort,
  ModelRequest,
  RunPersistence,
  ToolPort,
} from "./graph";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "conversation-1",
  messageId: "message-1",
  workspaceId: "ws-1",
  accountId: "account-1",
  requestedByUserId: "user-ada",
};

type Reply = { text?: string; toolCalls?: { id: string; name: string; input: unknown }[] };

function scriptedModel(replies: Reply[]) {
  const requests: ModelRequest[] = [];
  let index = 0;

  const model: ModelPort = {
    // eslint-disable-next-line @typescript-eslint/require-await
    async *stream(request) {
      // Snapshot: the graph appends to its own working list after each call.
      requests.push({ messages: [...request.messages], tools: request.tools });
      const reply = replies[index];
      index += 1;
      if (reply === undefined) throw new Error("the model was called more often than scripted");

      if (reply.text !== undefined && reply.text.length > 0) {
        for (const delta of reply.text.match(/.{1,6}/gs) ?? []) {
          yield { type: "text-delta", delta } satisfies ModelEvent;
        }
      }
      for (const call of reply.toolCalls ?? []) {
        yield { type: "tool-call", call } satisfies ModelEvent;
      }
      yield { type: "done" } satisfies ModelEvent;
    },
  };

  return { model, requests };
}

function memoryPersistence(options: { checkpoints?: { step: number; state: unknown }[] } = {}) {
  const saves: { step: number; state: { messages: ChatMessage[] } }[] = [];
  const checkpoints = [...(options.checkpoints ?? [])];
  const finished: { status: string; reason?: string }[] = [];
  let verdict: { ok: true } | { ok: false; status: "stopped" | "aborted"; reason: string } = {
    ok: true,
  };
  let checks = 0;

  const persistence: RunPersistence = {
    loadCheckpoint: () => {
      const latest = checkpoints.at(-1);
      return Promise.resolve(
        latest === undefined ? null : { checkpointId: `seed-${latest.step}`, ...latest },
      );
    },
    appendCheckpoint: (input) => {
      saves.push({ step: input.step, state: input.state });
      checkpoints.push({ step: input.step, state: input.state });
      return Promise.resolve();
    },
    checkAuthority: () => {
      checks += 1;
      return Promise.resolve(verdict);
    },
    finish: (_run, status, reason) => {
      finished.push({ status, reason });
      return Promise.resolve();
    },
  };

  return {
    persistence,
    saves,
    finished,
    checks: () => checks,
    authority(answer: typeof verdict) {
      verdict = answer;
    },
  };
}

function tools(result: unknown = { revision: "rev-1", blocks: [] }) {
  const executed: { call: { id: string; name: string; input: unknown }; run: AgentRunContext }[] =
    [];

  const port: ToolPort = {
    schemas: () => [
      {
        name: "doc.read",
        description: "Read the document.",
        parameters: { type: "object", properties: {} },
      },
    ],
    execute: (call, context) => {
      executed.push({ call, run: context });
      return Promise.resolve({ ok: true, output: result });
    },
  };

  return { port, executed };
}

function ids() {
  let index = 0;
  return () => `id-${(index += 1)}`;
}

describe("the agent graph", () => {
  it("answers a question from the document, with the read shown as a tool call", async () => {
    const { model, requests } = scriptedModel([
      {
        toolCalls: [
          {
            id: "call-1",
            name: "doc.read",
            input: { workspaceId: "ws-1", view: { kind: "outline" } },
          },
        ],
      },
      { text: "The document says hello." },
    ]);
    const { port, executed } = tools({
      revision: "rev-1",
      blocks: [{ id: "block-1", kind: "paragraph", level: null, text: "Hello", updatedBy: null }],
    });
    const memory = memoryPersistence();
    const events: AgentUiEvent[] = [];

    const status = await runAgentTurn(
      {
        model,
        tools: port,
        persistence: memory.persistence,
        emit: (event) => events.push(event),
        newId: ids(),
      },
      run,
      "What does the document say?",
    );

    expect(status).toBe("idle");
    expect(requests.map((request) => request.messages.length)).toEqual([1, 3]);
    expect(requests.map((request) => request.tools.map((tool) => tool.name))).toEqual([
      ["doc.read"],
      ["doc.read"],
    ]);
    expect(executed).toEqual([
      {
        call: {
          id: "call-1",
          name: "doc.read",
          input: { workspaceId: "ws-1", view: { kind: "outline" } },
        },
        run,
      },
    ]);

    expect(events).toContainEqual({
      type: "tool-input-available",
      toolCallId: "call-1",
      toolName: "doc.read",
      input: { workspaceId: "ws-1", view: { kind: "outline" } },
    });
    expect(events).toContainEqual({
      type: "tool-output-available",
      toolCallId: "call-1",
      output: {
        revision: "rev-1",
        blocks: [{ id: "block-1", kind: "paragraph", level: null, text: "Hello", updatedBy: null }],
      },
    });
    expect(events.at(-1)).toEqual({ type: "finish", status: "idle" });

    const transcript = memory.saves.at(-1)?.state.messages;
    expect(transcript).toHaveLength(4);
    expect(transcript?.at(-1)).toMatchObject({
      role: "assistant",
      text: "The document says hello.",
      toolCalls: [],
    });
    expect(memory.finished).toEqual([{ status: "idle", reason: undefined }]);
  });

  it("resumes from the last checkpoint without the person retyping anything", async () => {
    const priorMessages: ChatMessage[] = [
      { role: "user", id: "old-message", text: "What is this?" },
      { role: "assistant", id: "old-reply", text: "A product brief.", toolCalls: [] },
    ];
    const { model, requests } = scriptedModel([{ text: "It is still a product brief." }]);
    const memory = memoryPersistence({
      checkpoints: [{ step: 2, state: { messages: priorMessages } }],
    });

    const status = await runAgentTurn(
      {
        model,
        tools: tools().port,
        persistence: memory.persistence,
        emit: () => undefined,
        newId: ids(),
      },
      run,
      "And now?",
    );

    expect(status).toBe("idle");
    expect(requests[0]?.messages.map((message) => message.role)).toEqual([
      "user",
      "assistant",
      "user",
    ]);
    expect(memory.saves.at(0)?.step).toBe(3);
  });

  it("aborts at the next model call when the person can no longer act", async () => {
    const { model, requests } = scriptedModel([{ text: "Never reached." }]);
    const memory = memoryPersistence();
    memory.authority({ ok: false, status: "aborted", reason: "membership-removed" });
    const events: AgentUiEvent[] = [];

    const status = await runAgentTurn(
      {
        model,
        tools: tools().port,
        persistence: memory.persistence,
        emit: (event) => events.push(event),
        newId: ids(),
      },
      run,
      "Read the document.",
    );

    expect(status).toBe("aborted");
    expect(requests).toHaveLength(0);
    expect(memory.finished).toEqual([{ status: "aborted", reason: "membership-removed" }]);
    expect(events.at(-1)).toEqual({
      type: "finish",
      status: "aborted",
      reason: "membership-removed",
    });
  });

  it("aborts a read-only tool under the same check, before it runs", async () => {
    const { model } = scriptedModel([
      {
        toolCalls: [
          {
            id: "call-1",
            name: "doc.read",
            input: { workspaceId: "ws-1", view: { kind: "outline" } },
          },
        ],
      },
      { text: "Unused." },
    ]);
    const { port, executed } = tools();
    const memory = memoryPersistence();
    let checks = 0;
    memory.persistence.checkAuthority = () => {
      checks += 1;
      return Promise.resolve(
        checks === 1
          ? { ok: true }
          : ({ ok: false, status: "aborted", reason: "membership-removed" } as const),
      );
    };

    const status = await runAgentTurn(
      {
        model,
        tools: port,
        persistence: memory.persistence,
        emit: () => undefined,
        newId: ids(),
      },
      run,
      "Read the document.",
    );

    expect(status).toBe("aborted");
    expect(executed).toHaveLength(0);
    expect(memory.finished).toEqual([{ status: "aborted", reason: "membership-removed" }]);
  });

  it("stops where it is when the person stops the run", async () => {
    const { model } = scriptedModel([{ text: "Partial answer." }]);
    const memory = memoryPersistence();
    let checks = 0;
    memory.persistence.checkAuthority = () => {
      checks += 1;
      return Promise.resolve(
        checks === 1
          ? { ok: true }
          : ({ ok: false, status: "stopped", reason: "stopped-by-person" } as const),
      );
    };

    const status = await runAgentTurn(
      {
        model,
        tools: tools().port,
        persistence: memory.persistence,
        emit: () => undefined,
        newId: ids(),
      },
      run,
      "Answer slowly.",
    );

    expect(status).toBe("stopped");
    expect(memory.finished).toEqual([{ status: "stopped", reason: "stopped-by-person" }]);
  });
});
