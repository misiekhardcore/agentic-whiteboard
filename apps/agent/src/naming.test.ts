import { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { ChatResult } from "@langchain/core/outputs";
import { MemorySaver } from "@langchain/langgraph";
import type { ThreadRecord, ThreadStores } from "@v2/db";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAgentGraph } from "./agent/graph";
import type { AgentGraphDependencies } from "./agent/graph";
import type { ToolCatalog } from "./agent/tools";
import { createAgentServer } from "./server";
import type { AgentServerOptions } from "./server";
import { aRun, memoryAgentStore } from "./test-support/memory-agent-store";
import { ScriptedChatModel } from "./test-support/scripted-model";

const servers: { close: (callback: (error?: Error) => void) => void }[] = [];

const CHANNEL_SECRET = "test-agent-channel-secret";

function call(url: string, init: RequestInit = {}): Promise<Response> {
  return fetch(url, {
    ...init,
    headers: { authorization: `Bearer ${CHANNEL_SECRET}`, ...(init.headers ?? {}) },
  });
}

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

async function withServer<T>(
  options: AgentServerOptions,
  run: (url: string) => Promise<T>,
): Promise<T> {
  const server = createAgentServer({ secret: CHANNEL_SECRET, ...options });
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The test server did not bind a TCP port");
  }

  return run(`http://127.0.0.1:${address.port}`);
}

async function until(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now();

  while (!check()) {
    if (Date.now() - started > timeoutMs) throw new Error("the naming job did not finish");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function aThread(overrides: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    id: "conversation-1",
    userId: "user-ada",
    accountId: "account-1",
    workspaceId: null,
    workspaceName: null,
    title: "Plan the invoicing",
    titleGenerated: false,
    branchedFromId: null,
    branchedFromMessageId: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: new Date("2026-11-30T12:00:00.000Z"),
    updatedAt: new Date("2026-11-30T12:00:00.000Z"),
    ...overrides,
  };
}

function memoryThreads(initial: ThreadRecord[]) {
  const rows = initial.map((one) => ({ ...one }));

  const store: ThreadStores = {
    findById: (id) => Promise.resolve(rows.find((row) => row.id === id) ?? null),
    listForUser: () => Promise.resolve({ threads: [], nextCursor: null, total: 0 }),
    create: () => Promise.reject(new Error("chat.thread.create is not the agent's")),
    rename: (id, title) => {
      const row = rows.find((one) => one.id === id);
      if (row === undefined) return Promise.reject(new Error("missing"));
      row.title = title;
      return Promise.resolve(row);
    },
    setArchived: () => Promise.reject(new Error("chat.thread.archive is not the agent's")),
    touch: () => Promise.resolve(),
    nameFromFirstMessage: () => Promise.resolve(),
    nameGeneratedThread: (id, input) => {
      const row = rows.find((one) => one.id === id);
      if (row === undefined || row.titleGenerated) return Promise.resolve(false);

      row.title = input.title;
      row.titleGenerated = true;
      return Promise.resolve(true);
    },
    remove: () => Promise.resolve(),
    expired: () => Promise.resolve([]),
    close: () => Promise.resolve(),
  };

  return { store, rows };
}

function graphDeps(checkpointer: MemorySaver, conversationId: string): AgentGraphDependencies {
  return {
    model: null as never,
    catalog: { definitions: () => [] } as unknown as ToolCatalog,
    authority: { check: () => Promise.resolve({ ok: true }) },
    checkpointer,
    run: {
      runId: "",
      conversationId,
      messageId: "",
      workspaceId: null,
      accountId: "account-1",
      requestedByUserId: "user-ada",
    },
  };
}

async function seedEarlierTurn(
  checkpointer: MemorySaver,
  conversationId: string,
  messages: BaseMessage[],
) {
  await createAgentGraph(graphDeps(checkpointer, conversationId)).updateState(
    { configurable: { thread_id: conversationId } },
    { messages, outcome: null },
  );
}

class PendingTitleModel extends BaseChatModel {
  _llmType(): string {
    return "pending-title";
  }

  _generate(): Promise<ChatResult> {
    return new Promise<ChatResult>(() => undefined);
  }

  override bindTools() {
    return this;
  }
}

describe("naming a thread after its first turn", () => {
  it("replaces the derived title once, from the turn's first exchange", async () => {
    const memory = memoryAgentStore();
    const checkpointer = new MemorySaver();
    const threads = memoryThreads([aThread()]);
    const titleModel = new ScriptedChatModel([new AIMessage('"Invoicing schema plan."')]);

    const result = await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([new AIMessage("Here is the plan.")]),
        checkpointer,
        threads: threads.store,
        titleModel,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        memory.addRun(aRun({ id: "run-1", conversationId: "conversation-1" }));
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Plan the invoicing schema" }),
        });

        return response.text();
      },
    );

    expect(result).toContain("Here is the plan.");
    await until(() => threads.rows[0]?.title === "Invoicing schema plan");

    expect(threads.rows[0]?.titleGenerated).toBe(true);
    const seen = titleModel.calls[0]?.messages.at(-1)?.content;
    expect(seen).toContain("Plan the invoicing schema");
    expect(seen).toContain("Here is the plan.");
  });

  it("does not make the stream wait for the title", async () => {
    const memory = memoryAgentStore();
    const checkpointer = new MemorySaver();
    const threads = memoryThreads([aThread()]);

    const body = await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([new AIMessage("Here is the plan.")]),
        checkpointer,
        threads: threads.store,
        titleModel: new PendingTitleModel({}),
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        memory.addRun(aRun({ id: "run-1", conversationId: "conversation-1" }));
        const response = await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Plan the invoicing schema" }),
        });

        return response.text();
      },
    );

    expect(body).toContain("Here is the plan.");
    expect(memory.runs.get("run-1")).toMatchObject({ status: "idle" });
    expect(threads.rows[0]?.title).toBe("Plan the invoicing");
  });

  it("leaves a later turn's title alone and asks no model", async () => {
    const memory = memoryAgentStore();
    const checkpointer = new MemorySaver();
    const threads = memoryThreads([aThread({ title: "Q1 launch" })]);
    const titleModel = new ScriptedChatModel([new AIMessage("A new name")]);

    await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([new AIMessage("Here is the cache plan.")]),
        checkpointer,
        threads: threads.store,
        titleModel,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await seedEarlierTurn(checkpointer, "conversation-1", [
          new HumanMessage({ id: "m1", content: "Plan the invoicing schema" }),
          new AIMessage({ id: "a1", content: "Here is the plan." }),
        ]);
        memory.addRun(aRun({ id: "run-1", conversationId: "conversation-1" }));
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Now the cache" }),
        }).then((response) => response.text());
      },
    );

    await until(() => memory.runs.get("run-1")?.status === "idle");
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(titleModel.calls).toHaveLength(0);
    expect(threads.rows[0]?.title).toBe("Q1 launch");
    expect(threads.rows[0]?.titleGenerated).toBe(false);
  });

  it("replaces a title the person renamed before the model named the thread", async () => {
    const memory = memoryAgentStore();
    const checkpointer = new MemorySaver();
    const threads = memoryThreads([aThread({ title: "Q1 launch" })]);
    const titleModel = new ScriptedChatModel([new AIMessage("A new name")]);

    await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([new AIMessage("Here is the plan.")]),
        checkpointer,
        threads: threads.store,
        titleModel,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        memory.addRun(aRun({ id: "run-1", conversationId: "conversation-1" }));
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Plan the invoicing schema" }),
        }).then((response) => response.text());
      },
    );

    await until(() => threads.rows[0]?.title === "A new name");

    expect(threads.rows[0]?.titleGenerated).toBe(true);
    expect(titleModel.calls).toHaveLength(1);
  });

  it("leaves the derived title and the run intact when the title model fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const memory = memoryAgentStore();
    const checkpointer = new MemorySaver();
    const threads = memoryThreads([aThread()]);

    await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([new AIMessage("Here is the plan.")]),
        checkpointer,
        threads: threads.store,
        titleModel: new ScriptedChatModel([]),
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        memory.addRun(aRun({ id: "run-1", conversationId: "conversation-1" }));
        await call(`${url}/turns`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ runId: "run-1", text: "Plan the invoicing schema" }),
        }).then((response) => response.text());
      },
    );

    await until(() => logged.mock.calls.some((entry) => entry[0] === "[ai] titles"));

    expect(threads.rows[0]?.title).toBe("Plan the invoicing");
    expect(threads.rows[0]?.titleGenerated).toBe(false);
    expect(memory.runs.get("run-1")).toMatchObject({ status: "idle" });
  });
});
