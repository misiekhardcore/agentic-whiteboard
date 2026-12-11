import { createServer } from "node:http";
import type { Server } from "node:http";

import { AIMessage, HumanMessage } from "@langchain/core/messages";
import { afterEach, describe, expect, it, vi } from "vitest";

import { nameThread, titleModelFromEnvironment } from "./agent/title";

const servers: Server[] = [];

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

type Reply = { status: number; body: unknown };

async function fixture(reply: Reply | ((body: Record<string, unknown>) => Reply)) {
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

      const answer = typeof reply === "function" ? reply(body) : reply;
      response.writeHead(answer.status, { "content-type": "application/json" });
      response.end(JSON.stringify(answer.body));
    });
  });

  servers.push(server);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });

  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("The fixture server did not bind a TCP port");
  }

  return { url: `http://127.0.0.1:${address.port}/v1`, requests, headers };
}

function completion(content: string): Reply {
  return {
    status: 200,
    body: {
      id: "chatcmpl-1",
      object: "chat.completion",
      created: 0,
      model: "title-model",
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    },
  };
}

function memoryThreads(title: string) {
  const row = { id: "thread-1", title, titleGeneratedAt: null as Date | null };

  return {
    row,
    threads: {
      findById: (id: string) => Promise.resolve(id === row.id ? row : null),
      nameGeneratedThread: (id: string, input: { title: string; now: Date }) => {
        if (id !== row.id || row.titleGeneratedAt !== null) return Promise.resolve(false);

        row.title = input.title;
        row.titleGeneratedAt = input.now;
        return Promise.resolve(true);
      },
    },
  };
}

const exchange = [
  new HumanMessage({ id: "m1", content: "Plan the invoicing schema for the launch" }),
  new AIMessage({ id: "a1", content: "Three tables and a migration." }),
];

describe("the title endpoint configuration", () => {
  it("selects its own model, key and reasoning effort when the endpoint is set", async () => {
    const endpoint = await fixture(completion('"Invoicing schema plan."'));
    const model = titleModelFromEnvironment({
      TITLE_AI_BASE_URL: endpoint.url,
      TITLE_AI_API_KEY: "title-key",
      TITLE_AI_MODEL: "title-model",
      TITLE_AI_REASONING_EFFORT: "low",
    });
    const { row, threads } = memoryThreads("Plan the invoicing");

    const named = await nameThread({
      threadId: "thread-1",
      messages: exchange,
      model,
      threads,
      now: () => new Date("2026-12-11T10:00:00.000Z"),
    });

    expect(named).toBe(true);
    expect(row.title).toBe("Invoicing schema plan");
    expect(endpoint.requests[0]?.model).toBe("title-model");
    expect(endpoint.requests[0]?.reasoning_effort).toBe("low");
    expect(endpoint.headers[0]).toBe("Bearer title-key");
  });

  it("sends no reasoning effort unless the person configured one", async () => {
    const endpoint = await fixture(completion("Invoicing schema"));
    const model = titleModelFromEnvironment({
      TITLE_AI_BASE_URL: endpoint.url,
      TITLE_AI_API_KEY: "title-key",
      TITLE_AI_MODEL: "title-model",
    });
    const { threads } = memoryThreads("New chat");

    await nameThread({ threadId: "thread-1", messages: exchange, model, threads });

    expect(endpoint.requests[0]?.model).toBe("title-model");
    expect(endpoint.requests[0]).not.toHaveProperty("reasoning_effort");
  });

  it("has no title model until every part of the endpoint is set", () => {
    expect(titleModelFromEnvironment({})).toBeNull();
    expect(
      titleModelFromEnvironment({
        TITLE_AI_BASE_URL: "http://title.local/v1",
        TITLE_AI_MODEL: "m",
      }),
    ).toBeNull();
  });
});

describe("a title endpoint that fails", () => {
  it("keeps the derived title, writes nothing and logs the title failure", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const endpoint = await fixture({ status: 500, body: { error: { message: "down" } } });
    const model = titleModelFromEnvironment({
      TITLE_AI_BASE_URL: endpoint.url,
      TITLE_AI_API_KEY: "title-key",
      TITLE_AI_MODEL: "title-model",
    });
    const { row, threads } = memoryThreads("Plan the invoicing");

    const named = await nameThread({ threadId: "thread-1", messages: exchange, model, threads });

    expect(named).toBe(false);
    expect(row.title).toBe("Plan the invoicing");
    expect(row.titleGeneratedAt).toBeNull();
    expect(logged).toHaveBeenCalledWith("[ai] titles", expect.anything());
  });

  it("treats an empty title as a failure", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const endpoint = await fixture(completion('  "\n".  '));
    const model = titleModelFromEnvironment({
      TITLE_AI_BASE_URL: endpoint.url,
      TITLE_AI_API_KEY: "title-key",
      TITLE_AI_MODEL: "title-model",
    });
    const { row, threads } = memoryThreads("Plan the invoicing");

    const named = await nameThread({ threadId: "thread-1", messages: exchange, model, threads });

    expect(named).toBe(false);
    expect(row.title).toBe("Plan the invoicing");
    expect(row.titleGeneratedAt).toBeNull();
    expect(logged).toHaveBeenCalledWith("[ai] titles", expect.anything());
  });
});
