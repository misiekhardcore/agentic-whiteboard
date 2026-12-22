import { createServer } from "node:http";

import { AIMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import type { LlmUsageStores, ThreadRecord, ThreadStores } from "@v2/db";
import { seal } from "@v2/secrets";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAgentServer } from "./server";
import type { AgentServerOptions } from "./service/context";
import { aRun, memoryAgentStore } from "./test-support/memory-agent-store";
import { KEK, KEK_BASE64, aSecret, memorySecrets } from "./test-support/memory-secrets";
import { memoryUsage } from "./test-support/memory-usage";
import { ScriptedChatModel, updatePlanReply } from "./test-support/scripted-model";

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
    if (Date.now() - started > timeoutMs) throw new Error("the condition did not become true");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function turn(url: string, runId = "run-1"): Promise<Response> {
  return call(`${url}/turns`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ runId, text: "What does it say?" }),
  });
}

async function endpoint(status: number, reply: unknown) {
  const requests: Record<string, unknown>[] = [];
  const headers: (string | undefined)[] = [];

  const server = createServer((request, response) => {
    let raw = "";
    request.on("data", (chunk: Buffer) => {
      raw += chunk.toString();
    });
    request.on("end", () => {
      const body = raw.length === 0 ? {} : (JSON.parse(raw) as Record<string, unknown>);
      requests.push(body);
      headers.push(request.headers.authorization);

      if (body.stream === true && status === 200) {
        response.writeHead(200, { "content-type": "text/event-stream" });
        const chunk = {
          id: "chatcmpl-1",
          object: "chat.completion.chunk",
          created: 0,
          model: "org-model",
          choices: [
            { index: 0, delta: { role: "assistant", content: "Stored." }, finish_reason: null },
          ],
        };
        const done = {
          ...chunk,
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
          usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
        };
        response.end(
          `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(done)}\n\ndata: [DONE]\n\n`,
        );
        return;
      }

      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(reply));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The endpoint fixture did not bind a TCP port");
  }

  return { url: `http://127.0.0.1:${address.port}/v1`, requests, headers };
}

function aThread(overrides: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    id: "conversation-1",
    memberId: "member-1",
    workspaceId: null,
    workspaceName: null,
    title: "Plan the invoicing",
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
    listForMember: () => Promise.resolve({ threads: [], nextCursor: null, total: 0 }),
    create: () => Promise.reject(new Error("not expected")),
    rename: (id, title) => {
      const row = rows.find((one) => one.id === id);
      if (row === undefined) return Promise.reject(new Error("missing"));
      row.title = title;
      return Promise.resolve(row);
    },
    setArchived: () => Promise.reject(new Error("not expected")),
    touch: () => Promise.resolve(),
    nameFromFirstMessage: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    expired: () => Promise.resolve([]),
    close: () => Promise.resolve(),
  };

  return { store, rows };
}

describe("recording LLM usage events", () => {
  it("records one chat event with its model, source, token counts, latency and status", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const usage = memoryUsage();
    const model = new ScriptedChatModel([
      updatePlanReply("Answer plan", ["Answer the question"]),
      new AIMessage({
        content: "Hello.",
        usage_metadata: {
          input_tokens: 12,
          output_tokens: 5,
          total_tokens: 17,
          input_token_details: { cache_read: 3 },
        },
      }),
    ]);

    await withServer(
      {
        store: memory.store,
        model,
        checkpointer: new MemorySaver(),
        usage: usage.store,
        env: { CHAT_AI_PROVIDER: "openai", CHAT_AI_MODEL: "deployment-model" },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await (await turn(url)).text();
        await until(() => usage.events.length === 2);
      },
    );

    const event = usage.events.find((one) => one.inputTokens === 12);
    expect(event).toMatchObject({
      organizationId: "org-1",
      memberId: "member-1",
      conversationId: "conversation-1",
      runId: "run-1",
      messageId: "message-1",
      useCase: "chat",
      provider: "openai",
      model: "deployment-model",
      modelSource: "deployment",
      inputTokens: 12,
      outputTokens: 5,
      cachedTokens: 3,
      status: "success",
      errorReason: null,
    });
    expect(event?.latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("writes one row per model call when one run calls the model more than once", async () => {
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const usage = memoryUsage();
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "plan-1",
            name: "update_plan",
            args: {
              title: "Plan",
              steps: [{ title: "Read it", status: "running" }],
            },
          },
        ],
        usage_metadata: { input_tokens: 5, output_tokens: 1, total_tokens: 6 },
      }),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-1",
            name: "doc_read",
            args: { workspaceId: "ws-1", view: { kind: "outline" } },
          },
        ],
        usage_metadata: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
      }),
      new AIMessage({
        content: "Done.",
        usage_metadata: { input_tokens: 20, output_tokens: 8, total_tokens: 28 },
      }),
    ]);

    await withServer(
      {
        store: memory.store,
        model,
        checkpointer: new MemorySaver(),
        usage: usage.store,
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await (await turn(url)).text();
        await until(() => usage.events.length === 3);
      },
    );

    expect(usage.events).toHaveLength(3);
    expect(usage.events.map((event) => event.inputTokens).sort((a, b) => a - b)).toEqual([
      5, 10, 20,
    ]);
    expect(usage.events.every((event) => event.runId === "run-1")).toBe(true);
  });

  it("records a title model call with use_case title and no run", async () => {
    const memory = memoryAgentStore();
    const usage = memoryUsage();
    const threads = memoryThreads([aThread()]);
    const titleModel = new ScriptedChatModel([
      new AIMessage({
        content: '"Invoicing schema plan."',
        usage_metadata: {
          input_tokens: 30,
          output_tokens: 4,
          total_tokens: 34,
          input_token_details: { cache_read: 6 },
        },
      }),
    ]);

    await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([
          updatePlanReply("Plan", ["Answer the question"]),
          new AIMessage("Here is the plan."),
        ]),
        checkpointer: new MemorySaver(),
        threads: threads.store,
        titleModel,
        usage: usage.store,
        env: { TITLE_AI_PROVIDER: "groq", TITLE_AI_MODEL: "title-model" },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        memory.addRun(aRun());
        await (await turn(url)).text();
        await until(() => usage.events.some((event) => event.useCase === "title"));
      },
    );

    const titleEvent = usage.events.find((event) => event.useCase === "title");
    expect(titleEvent).toMatchObject({
      organizationId: "org-1",
      memberId: "member-1",
      conversationId: "conversation-1",
      runId: null,
      messageId: null,
      useCase: "title",
      provider: "groq",
      model: "title-model",
      modelSource: "deployment",
      inputTokens: 30,
      outputTokens: 4,
      cachedTokens: 6,
      status: "success",
    });
  });

  it("records a 401 as auth_error, fails with model-unauthorized, writes the secret failure and leaks no key", async () => {
    const key = "org-secret-key-1234567890";
    const logged: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
    const api = await endpoint(401, {
      error: {
        message: `Incorrect API key provided: ${key}. ${"detail ".repeat(80)}`,
      },
    });
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const usage = memoryUsage();
    const secrets = memorySecrets([
      aSecret({
        provider: "openai",
        baseUrl: api.url,
        modelName: "org-model",
        keyCiphertext: seal(key, { kek: KEK, organizationId: "org-1" }),
      }),
    ]);

    let streamBody = "";
    await withServer(
      {
        store: memory.store,
        checkpointer: new MemorySaver(),
        secrets: secrets.store,
        usage: usage.store,
        env: { MODEL_KEY_KEK: KEK_BASE64 },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        streamBody = await (await turn(url)).text();
        await until(() => usage.events.length === 1 && secrets.failures.length === 1);
      },
    );

    expect(usage.events[0]).toMatchObject({
      organizationId: "org-1",
      memberId: "member-1",
      conversationId: "conversation-1",
      runId: "run-1",
      messageId: "message-1",
      useCase: "chat",
      provider: "openai",
      model: "org-model",
      modelSource: "organization",
      status: "auth_error",
    });
    expect(usage.events[0]?.errorReason).toBeDefined();
    expect(usage.events[0]?.errorReason?.length).toBeLessThanOrEqual(300);
    expect(usage.events[0]?.errorReason).not.toContain(key);
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "failed",
      abortReason: "model-unauthorized",
    });
    expect(secrets.failures).toHaveLength(1);
    expect(secrets.failures[0]).toMatchObject({
      organizationId: "org-1",
      useCase: "chat",
      reason: "model-unauthorized",
    });
    expect(secrets.failures[0]?.at).toBeInstanceOf(Date);
    expect(streamBody).not.toContain(key);
    expect(JSON.stringify(memory.runs.get("run-1"))).not.toContain(key);
    expect(JSON.stringify(logged)).not.toContain(key);
  });

  it("records a 429 as rate_limited, fails with model-rate-limited and writes the secret failure", async () => {
    const key = "org-secret-key-rate-limit";
    const api = await endpoint(429, {
      error: { message: `Rate limit reached for key ${key}. Try again in 3600s.` },
    });
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const usage = memoryUsage();
    const secrets = memorySecrets([
      aSecret({
        provider: "openai",
        baseUrl: api.url,
        modelName: "org-model",
        keyCiphertext: seal(key, { kek: KEK, organizationId: "org-1" }),
      }),
    ]);

    await withServer(
      {
        store: memory.store,
        checkpointer: new MemorySaver(),
        secrets: secrets.store,
        usage: usage.store,
        env: { MODEL_KEY_KEK: KEK_BASE64 },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await (await turn(url)).text();
        await until(() => usage.events.length === 1 && secrets.failures.length === 1);
      },
    );

    expect(usage.events[0]).toMatchObject({
      useCase: "chat",
      modelSource: "organization",
      status: "rate_limited",
    });
    expect(usage.events[0]?.errorReason).not.toContain(key);
    expect(memory.runs.get("run-1")).toMatchObject({
      status: "failed",
      abortReason: "model-rate-limited",
    });
    expect(secrets.failures).toHaveLength(1);
    expect(secrets.failures[0]).toMatchObject({
      organizationId: "org-1",
      useCase: "chat",
      reason: "model-rate-limited",
    });
    expect(secrets.failures[0]?.at).toBeInstanceOf(Date);
  });

  it("records a deployment model failure with source deployment and writes no secret failure", async () => {
    const api = await endpoint(401, { error: { message: "Invalid API key" } });
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const usage = memoryUsage();
    const secrets = memorySecrets([]);

    await withServer(
      {
        store: memory.store,
        checkpointer: new MemorySaver(),
        secrets: secrets.store,
        usage: usage.store,
        env: {
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: "deployment-key",
          OPENAI_BASE_URL: api.url,
        },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await (await turn(url)).text();
        await until(() => usage.events.length === 1);
      },
    );

    expect(usage.events[0]).toMatchObject({
      useCase: "chat",
      provider: "openai",
      model: "deployment-model",
      modelSource: "deployment",
      status: "auth_error",
    });
    expect(secrets.failures).toEqual([]);
  });

  it("logs a sanitized error when the usage row cannot be saved", async () => {
    const key = "org-secret-key-usage-log";
    const logged: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logged.push(args);
    });
    const api = await endpoint(401, { error: { message: `Invalid API key ${key}` } });
    const memory = memoryAgentStore();
    memory.addRun(aRun());
    const brokenUsage: LlmUsageStores = {
      append: () => Promise.reject(new Error(`the usage row failed for ${key}`)),
      list: () => Promise.resolve([]),
    };

    await withServer(
      {
        store: memory.store,
        checkpointer: new MemorySaver(),
        usage: brokenUsage,
        env: {
          CHAT_AI_PROVIDER: "openai",
          CHAT_AI_MODEL: "deployment-model",
          OPENAI_API_KEY: key,
          OPENAI_BASE_URL: api.url,
        },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        await (await turn(url)).text();
        await until(() => logged.length > 0);
      },
    );

    expect(logged.some((entry) => JSON.stringify(entry).includes("usage event did not save"))).toBe(
      true,
    );
    expect(JSON.stringify(logged)).not.toContain(key);
  });

  it("records a title secret failure on the title use case row", async () => {
    const key = "org-title-secret-key";
    const api = await endpoint(401, { error: { message: `Invalid API key ${key}` } });
    const memory = memoryAgentStore();
    const usage = memoryUsage();
    const threads = memoryThreads([aThread()]);
    const secrets = memorySecrets([
      aSecret({
        useCase: "title",
        provider: "openai",
        baseUrl: api.url,
        modelName: "org-title-model",
        keyCiphertext: seal(key, { kek: KEK, organizationId: "org-1" }),
      }),
    ]);

    await withServer(
      {
        store: memory.store,
        model: new ScriptedChatModel([
          updatePlanReply("Plan", ["Answer the question"]),
          new AIMessage("Here is the plan."),
        ]),
        checkpointer: new MemorySaver(),
        threads: threads.store,
        secrets: secrets.store,
        usage: usage.store,
        env: { MODEL_KEY_KEK: KEK_BASE64 },
        heartbeatIntervalMs: 60_000,
      },
      async (url) => {
        memory.addRun(aRun());
        await (await turn(url)).text();
        await until(
          () =>
            usage.events.some((event) => event.useCase === "title") &&
            secrets.failures.length === 1,
        );
      },
    );

    const titleEvent = usage.events.find((event) => event.useCase === "title");
    expect(titleEvent).toMatchObject({
      useCase: "title",
      runId: null,
      modelSource: "organization",
      status: "auth_error",
    });
    expect(titleEvent?.errorReason).not.toContain(key);
    expect(secrets.failures).toHaveLength(1);
    expect(secrets.failures[0]).toMatchObject({
      organizationId: "org-1",
      useCase: "title",
      reason: "model-unauthorized",
    });
    expect(secrets.failures[0]?.at).toBeInstanceOf(Date);
  });
});
