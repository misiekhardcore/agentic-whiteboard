import type { AgentUiEvent } from "@v2/contracts";
import { afterEach, describe, expect, it } from "vitest";

import type { AgentRunContext, ModelEvent, ModelRequest, ModelPort, ToolPort } from "./agent/graph";
import { createAgentServer } from "./server";
import { aRun, memoryAgentStore } from "./test-support/memory-agent-store";

const servers: import("node:http").Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers
      .splice(0)
      .map(
        (server) =>
          new Promise<void>((resolve, reject) =>
            server.close((error) => (error === undefined ? resolve() : reject(error))),
          ),
      ),
  );
});

async function serve(options: Parameters<typeof createAgentServer>[0]): Promise<string> {
  const server = createAgentServer(options);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (address === null || typeof address === "string") throw new Error("no port");
  return `http://127.0.0.1:${address.port}`;
}

function scriptedModel(
  replies: { text?: string; toolCalls?: { id: string; name: string; input: unknown }[] }[],
) {
  const requests: ModelRequest[] = [];
  let index = 0;
  let calls = 0;

  const model: ModelPort = {
    // eslint-disable-next-line @typescript-eslint/require-await
    async *stream(request) {
      calls += 1;
      requests.push({ messages: [...request.messages], tools: request.tools });
      const reply = replies[index];
      index += 1;
      if (reply === undefined) throw new Error("unexpected model call");
      if (reply.text !== undefined)
        yield { type: "text-delta", delta: reply.text } satisfies ModelEvent;
      for (const call of reply.toolCalls ?? []) {
        yield { type: "tool-call", call } satisfies ModelEvent;
      }
      yield { type: "done" } satisfies ModelEvent;
    },
  };

  return { model, requests, calls: () => calls };
}

function docTool(): ToolPort {
  return {
    schemas: () => [
      { name: "doc.read", description: "Read the document.", parameters: { type: "object" } },
    ],
    execute: (_call: { id: string; name: string; input: unknown }, run: AgentRunContext) => {
      expect(run.requestedByUserId).toBe("user-ada");
      return Promise.resolve({
        ok: true,
        output: {
          revision: "rev-1",
          blocks: [
            { id: "block-1", kind: "paragraph", level: null, text: "Hello", updatedBy: null },
          ],
        },
      });
    },
  };
}

function eventsOf(body: string): AgentUiEvent[] {
  return body
    .split("\n\n")
    .map((block) => block.trim())
    .filter((block) => block.startsWith("data: ") && block !== "data: [DONE]")
    .map((block) => JSON.parse(block.slice("data: ".length)) as AgentUiEvent);
}

describe("the agent service's turn endpoint", () => {
  it("streams the answer and serves the same thread from the checkpoint", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun());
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
      { text: "It says hello." },
    ]);
    const url = await serve({ store: memory.store, model, tools: docTool() });

    const response = await fetch(`${url}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: "run-1", text: "What does the document say?" }),
    });

    expect(response.status).toBe(200);
    const events = eventsOf(await response.text());
    expect(events).toContainEqual({
      type: "tool-input-available",
      toolCallId: "call-1",
      toolName: "doc.read",
      input: { workspaceId: "ws-1", view: { kind: "outline" } },
    });
    expect(events.at(-1)).toEqual({ type: "finish", status: "idle" });

    const history = (await (await fetch(`${url}/threads/conversation-1`)).json()) as {
      messages: { role: string; parts: { type: string; toolName?: string; output?: unknown }[] }[];
      status: string;
    };

    expect(history.status).toBe("idle");
    expect(history.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(history.messages[1]?.parts).toEqual([
      {
        type: "tool-call",
        toolCallId: "call-1",
        toolName: "doc.read",
        input: { workspaceId: "ws-1", view: { kind: "outline" } },
        output: {
          revision: "rev-1",
          blocks: [
            { id: "block-1", kind: "paragraph", level: null, text: "Hello", updatedBy: null },
          ],
        },
      },
      { type: "text", text: "It says hello." },
    ]);
  });

  it("keeps one turn for one message identity and refuses a second execution", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const { model, calls } = scriptedModel([{ text: "One answer." }]);
    const url = await serve({ store: memory.store, model, tools: docTool() });

    const first = await fetch(`${url}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: "run-1", text: "Hello" }),
    });
    await first.text();

    const second = await fetch(`${url}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: "run-1", text: "Hello" }),
    });

    expect(second.status).toBe(409);
    expect(await second.json()).toEqual({ status: "idle" });
    expect(calls()).toBe(1);
    expect(memory.checkpoints).toHaveLength(2);
  });

  it("aborts a run when the person can no longer act, and says why in history", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    memory.setMembership(false);
    const { model, calls } = scriptedModel([{ text: "Never reached." }]);
    const url = await serve({ store: memory.store, model, tools: docTool() });

    const response = await fetch(`${url}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: "run-1", text: "Read it." }),
    });
    const events = eventsOf(await response.text());

    expect(events.at(-1)).toEqual({
      type: "finish",
      status: "aborted",
      reason: "membership-removed",
    });
    expect(calls()).toBe(0);

    const history = (await (await fetch(`${url}/threads/conversation-1`)).json()) as {
      status: string;
      abortReason: string;
    };
    expect(history).toMatchObject({ status: "aborted", abortReason: "membership-removed" });
  });

  it("keeps running when the browser's stream goes away", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const slow: ModelPort = {
      async *stream() {
        yield { type: "text-delta", delta: "Still " } satisfies ModelEvent;
        await new Promise((resolve) => setTimeout(resolve, 30));
        yield { type: "text-delta", delta: "working." } satisfies ModelEvent;
        yield { type: "done" } satisfies ModelEvent;
      },
    };
    const url = await serve({ store: memory.store, model: slow, tools: docTool() });

    const response = await fetch(`${url}/turns`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId: "run-1", text: "Keep going." }),
    });
    expect(response.status).toBe(200);

    // The tab closes; the run does not.
    await response.body?.cancel().catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 150));

    const history = (await (await fetch(`${url}/threads/conversation-1`)).json()) as {
      status: string;
      messages: { parts: { type: string; text?: string }[] }[];
    };

    expect(history.status).toBe("idle");
    expect(history.messages.at(-1)?.parts).toContainEqual({
      type: "text",
      text: "Still working.",
    });
  });

  it("stops a run where it is when the person asks", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const url = await serve({
      store: memory.store,
      model: scriptedModel([{ text: "x" }]).model,
      tools: docTool(),
    });

    const stopped = await fetch(`${url}/runs/run-1/stop`, { method: "POST" });

    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toEqual({ status: "stopped" });
    expect(await memory.store.getRun("run-1")).toMatchObject({ status: "stopped" });
  });
});
