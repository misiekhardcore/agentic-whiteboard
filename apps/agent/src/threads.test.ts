import { MemorySaver } from "@langchain/langgraph";
import type { ThreadRecord, ThreadStores } from "@v2/db";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAgentServer } from "./server";
import type { AgentServerOptions } from "./server";
import { memoryAgentStore } from "./test-support/memory-agent-store";

const servers: { close: (callback: (error?: Error) => void) => void }[] = [];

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

async function withServer<T>(
  options: AgentServerOptions,
  run: (url: string) => Promise<T>,
): Promise<T> {
  const server = createAgentServer(options);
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

function aThread(overrides: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    id: "thread-1",
    userId: "user-ada",
    accountId: "account-1",
    workspaceId: null,
    workspaceName: null,
    title: "New chat",
    archivedAt: null,
    deleteAfter: null,
    createdAt: new Date("2026-11-30T12:00:00.000Z"),
    updatedAt: new Date("2026-11-30T12:00:00.000Z"),
    ...overrides,
  };
}

function memoryThreads(initial: ThreadRecord[], events: string[] = []) {
  const rows = initial.map((one) => ({ ...one }));

  const store: ThreadStores = {
    findById: (id) => Promise.resolve(rows.find((row) => row.id === id) ?? null),
    listForUser: () => Promise.resolve({ threads: [], nextCursor: null, total: 0 }),
    create: () => Promise.reject(new Error("chat.thread.create is not the agent's")),
    rename: () => Promise.reject(new Error("chat.thread.rename is not the agent's")),
    setArchived: () => Promise.reject(new Error("chat.thread.archive is not the agent's")),
    touch: () => Promise.resolve(),
    nameFromFirstMessage: () => Promise.resolve(),
    remove: (id) => {
      events.push(`remove:${id}`);
      const at = rows.findIndex((row) => row.id === id);
      if (at !== -1) rows.splice(at, 1);
      return Promise.resolve();
    },
    expired: (now) =>
      Promise.resolve(
        rows.filter((row) => row.deleteAfter !== null && row.deleteAfter.getTime() < now.getTime()),
      ),
    close: () => Promise.resolve(),
  };

  return { store, rows, events };
}

class FailingDeleteSaver extends MemorySaver {
  override deleteThread(): Promise<void> {
    return Promise.reject(new Error("the checkpoint store is down"));
  }
}

describe("deleting a chat thread", () => {
  it("removes the transcript and then the thread row", async () => {
    const events: string[] = [];
    const threads = memoryThreads([aThread()], events);
    const checkpointer = new MemorySaver();
    const deleteThread = checkpointer.deleteThread.bind(checkpointer);
    vi.spyOn(checkpointer, "deleteThread").mockImplementation((threadId) => {
      events.push(`checkpoint:${threadId}`);
      return deleteThread(threadId);
    });

    const result = await withServer(
      { store: memoryStubs().store, model: null, checkpointer, threads: threads.store },
      (url) => fetch(`${url}/threads/thread-1`, { method: "DELETE" }),
    );

    expect(result.status).toBe(200);
    await expect(result.json()).resolves.toEqual({ deleted: true, threadId: "thread-1" });
    expect(events).toEqual(["checkpoint:thread-1", "remove:thread-1"]);
    expect(threads.rows).toEqual([]);
  });

  it("keeps the row when the checkpoint thread cannot be removed", async () => {
    const threads = memoryThreads([aThread()]);

    const result = await withServer(
      {
        store: memoryStubs().store,
        model: null,
        checkpointer: new FailingDeleteSaver(),
        threads: threads.store,
      },
      (url) => fetch(`${url}/threads/thread-1`, { method: "DELETE" }),
    );

    expect(result.status).toBe(500);
    await expect(result.json()).resolves.toMatchObject({
      error: "The chat could not be deleted. Nothing was removed; try again.",
    });
    expect(threads.rows.map((row) => row.id)).toEqual(["thread-1"]);
  });

  it("answers a thread nobody owns without deleting anything", async () => {
    const events: string[] = [];
    const threads = memoryThreads([aThread()], events);
    const checkpointer = new MemorySaver();
    const deleteThread = vi.spyOn(checkpointer, "deleteThread");

    const result = await withServer(
      { store: memoryStubs().store, model: null, checkpointer, threads: threads.store },
      (url) => fetch(`${url}/threads/thread-missing`, { method: "DELETE" }),
    );

    expect(result.status).toBe(404);
    expect(deleteThread).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});

describe("the thread purge", () => {
  it("removes a thread whose thirty days are over, with its transcript", async () => {
    const events: string[] = [];
    const due = aThread({ deleteAfter: new Date("2026-12-01T00:00:00.000Z") });
    const threads = memoryThreads([due], events);

    const checkpointer = new MemorySaver();
    const deleteThread = checkpointer.deleteThread.bind(checkpointer);
    vi.spyOn(checkpointer, "deleteThread").mockImplementation((threadId) => {
      events.push(`checkpoint:${threadId}`);
      return deleteThread(threadId);
    });

    await withServer(
      {
        store: memoryStubs().store,
        model: null,
        checkpointer,
        threads: threads.store,
        reapIntervalMs: 10,
      },
      async (url) => {
        await fetch(`${url}/threads/thread-missing`, { method: "DELETE" });
        await new Promise((resolve) => setTimeout(resolve, 80));
      },
    );

    expect(events).toEqual(["checkpoint:thread-1", "remove:thread-1"]);
  });
});

function memoryStubs() {
  return memoryAgentStore();
}
