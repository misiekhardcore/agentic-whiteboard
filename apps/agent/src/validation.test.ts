import { afterEach, describe, expect, it } from "vitest";

import { createAgentServer } from "./server";

const servers: { close: (callback: (error?: Error) => void) => void }[] = [];

const CHANNEL_SECRET = "test-agent-channel-secret";

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

async function withServer<T>(run: (url: string) => Promise<T>): Promise<T> {
  const server = createAgentServer({ secret: CHANNEL_SECRET });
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

function post(url: string, path: string, body: unknown): Promise<Response> {
  return fetch(`${url}${path}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${CHANNEL_SECRET}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("the agent service's input checks", () => {
  it("answers a turn without its run id and text with a 400", async () => {
    const result = await withServer(async (url) => {
      const response = await post(url, "/turns", { runId: "run-1" });
      return { status: response.status, body: await response.json() };
    });

    expect(result).toEqual({
      status: 400,
      body: { error: "A turn needs a run id and its message text." },
    });
  });

  it("answers a turn with a non-boolean retry with a 400", async () => {
    const result = await withServer(async (url) => {
      const response = await post(url, "/turns", {
        runId: "run-1",
        text: "Read it.",
        retry: "yes",
      });
      const body = (await response.json()) as { error?: unknown };
      return { status: response.status, hasError: typeof body.error === "string" };
    });

    expect(result).toEqual({ status: 400, hasError: true });
  });

  it("answers a turn whose text is empty after trimming with a 400", async () => {
    const result = await withServer(async (url) => {
      const response = await post(url, "/turns", { runId: "run-1", text: "   " });
      return { status: response.status, body: await response.json() };
    });

    expect(result).toEqual({
      status: 400,
      body: { error: "The message must be between 1 and 32000 characters." },
    });
  });

  it("answers a branch without its source and message with a 400", async () => {
    const result = await withServer(async (url) => {
      const response = await post(url, "/threads/thread-1/fork", { sourceThreadId: "thread-1" });
      return { status: response.status, body: await response.json() };
    });

    expect(result).toEqual({
      status: 400,
      body: { error: "A branch needs the chat and the message it starts at." },
    });
  });

  it("answers an edit without its message with a 400", async () => {
    const result = await withServer(async (url) => {
      const response = await post(url, "/threads/thread-1/rewind", {});
      return { status: response.status, body: await response.json() };
    });

    expect(result).toEqual({
      status: 400,
      body: { error: "An edit needs the message it replaces." },
    });
  });

  it("answers an approval without its decision and a revise without a note with a 400", async () => {
    const result = await withServer(async (url) => {
      const missing = await post(url, "/approvals/decision", {
        runId: "run-1",
        toolCallId: "call-1",
      });
      const revise = await post(url, "/approvals/decision", {
        runId: "run-1",
        toolCallId: "call-1",
        decision: "revise",
        note: "   ",
      });
      return {
        statuses: [missing.status, revise.status],
        bodies: [await missing.json(), await revise.json()],
      };
    });

    const error =
      "An answer needs the run and call it answers, and a decision — approve, reject or revise, with a note to revise.";
    expect(result).toEqual({
      statuses: [400, 400],
      bodies: [{ error }, { error }],
    });
  });
});
