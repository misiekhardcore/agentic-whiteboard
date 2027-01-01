import { AIMessage, HumanMessage, ToolMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import type { ThreadRecord, ThreadStores } from "@v2/db";
import { describe, expect, it, vi } from "vitest";

import { createAgentGraph, readCheckpoint } from "./agent/graph";
import type { AgentGraphDependencies } from "./agent/graph";
import { planOfMessages } from "./agent/plan";
import type { ToolCatalog } from "./agent/tools";
import { call, withServer } from "./test-support/agent-server";
import { aRun, memoryAgentStore } from "./test-support/memory-agent-store";

function aThread(overrides: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    id: "thread-1",
    memberId: "member-1",
    workspaceId: null,
    workspaceName: null,
    title: "New chat",
    branchedFromId: null,
    branchedFromMessageId: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: new Date("2026-11-30T12:00:00.000Z"),
    updatedAt: new Date("2026-11-30T12:00:00.000Z"),
    ...overrides,
  };
}

function memoryThreads(initial: ThreadRecord[], events: string[] = []) {
  const rows = initial.map((one) => ({ ...one }));

  const store: ThreadStores = {
    findById: (id) => Promise.resolve(rows.find((row) => row.id === id) ?? null),
    listForMember: () => Promise.resolve({ threads: [], nextCursor: null, total: 0 }),
    create: () => Promise.reject(new Error("chat_thread_create is not the agent's")),
    rename: () => Promise.reject(new Error("chat_thread_rename is not the agent's")),
    setArchived: () => Promise.reject(new Error("chat_thread_archive is not the agent's")),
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
        rows.filter((row) => row.deletedAt !== null && row.deletedAt.getTime() < now.getTime()),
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
      (url) => call(`${url}/threads/thread-1`, { method: "DELETE" }),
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
      (url) => call(`${url}/threads/thread-1`, { method: "DELETE" }),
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
      (url) => call(`${url}/threads/thread-missing`, { method: "DELETE" }),
    );

    expect(result.status).toBe(404);
    expect(deleteThread).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});

describe("the thread purge", () => {
  it("removes a thread whose thirty days are over, with its transcript", async () => {
    const events: string[] = [];
    const due = aThread({ deletedAt: new Date("2026-12-01T00:00:00.000Z") });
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
        await call(`${url}/threads/thread-missing`, { method: "DELETE" });
        await new Promise((resolve) => setTimeout(resolve, 80));
      },
    );

    expect(events).toEqual(["checkpoint:thread-1", "remove:thread-1"]);
  });
});

function memoryStubs() {
  return memoryAgentStore();
}

function graphDeps(checkpointer: MemorySaver, conversationId: string): AgentGraphDependencies {
  return {
    model: null as never,
    catalog: (() => {
      const c: unknown = { definitions: () => [] };
      return c as ToolCatalog;
    })(),
    authority: { check: () => Promise.resolve({ ok: true }) },
    checkpointer,
    run: {
      runId: "",
      conversationId,
      messageId: "",
      workspaceId: null,
      organizationId: "org-1",
      memberId: "member-1",
      userId: "user-ada",
    },
  };
}

async function seedCheckpoint(
  checkpointer: MemorySaver,
  conversationId: string,
  messages: BaseMessage[],
) {
  await createAgentGraph(graphDeps(checkpointer, conversationId)).updateState(
    { configurable: { thread_id: conversationId } },
    { messages, outcome: null },
  );
}

const seededPlan = {
  title: "Cached plan",
  steps: [
    { title: "Done step", status: "done" as const },
    { title: "Next step", status: "running" as const },
  ],
};

function planMessages(): BaseMessage[] {
  return [
    new HumanMessage({ id: "m1", content: "Plan the schema" }),
    new AIMessage({
      id: "p1",
      content: "",
      tool_calls: [{ id: "plan-1", name: "update_plan", args: seededPlan }],
    }),
    new ToolMessage({
      tool_call_id: "plan-1",
      name: "update_plan",
      content: JSON.stringify({ ok: true, plan: seededPlan }),
    }),
    new AIMessage({ id: "a1", content: "Here is the plan." }),
  ];
}

describe("branching and editing a thread's checkpoint", () => {
  it("copies the transcript through a reply and marks the copied prompts as history", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
      new AIMessage({ id: "a1", content: "Here is the plan." }),
      new HumanMessage({ id: "m2", content: "Now the cache" }),
      new AIMessage({ id: "a2", content: "Here is the cache plan." }),
    ]);

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      (url) =>
        call(`${url}/threads/branch-1/fork`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sourceThreadId: "thread-1", messageId: "a1" }),
        }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ title: "Plan the schema" });

    const copied = await readCheckpoint(graphDeps(checkpointer, "branch-1"));
    expect(copied.map((message) => message.id)).toEqual(["m1", "a1"]);
    expect(copied[0]?.additional_kwargs.branched).toBe(true);
  });

  it("reads the copied transcript of a branch that has no run of its own", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
      new AIMessage({ id: "a1", content: "Here is the plan." }),
      new HumanMessage({ id: "m2", content: "Now the cache" }),
      new AIMessage({ id: "a2", content: "Here is the cache plan." }),
    ]);

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      async (url) => {
        await call(`${url}/threads/branch-1/fork`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sourceThreadId: "thread-1", messageId: "a1" }),
        });

        return call(`${url}/threads/branch-1`);
      },
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { messages: { id: string }[]; status: string };
    expect(body.messages.map((message) => message.id)).toEqual(["m1", "a1"]);
    expect(body.status).toBe("idle");
  });

  it("refuses an agent reply that has not finished", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
      new AIMessage({ id: "a1", content: "I am still working." }),
    ]);
    const store = memoryStubs();
    store.addRun(aRun({ id: "run-1", conversationId: "thread-1", messageId: "m1" }));

    const response = await withServer({ store: store.store, model: null, checkpointer }, (url) =>
      call(`${url}/threads/branch-1/fork`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceThreadId: "thread-1", messageId: "a1" }),
      }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "unfinished" });
  });

  it("rewinds the checkpoint before the edited prompt", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
      new AIMessage({ id: "a1", content: "Here is the plan." }),
      new HumanMessage({ id: "m2", content: "Now the cache" }),
      new AIMessage({ id: "a2", content: "Here is the cache plan." }),
    ]);

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      (url) =>
        call(`${url}/threads/thread-1/rewind`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messageId: "m2" }),
        }),
    );

    expect(response.status).toBe(200);
    const kept = await readCheckpoint(graphDeps(checkpointer, "thread-1"));
    expect(kept.map((message) => message.id)).toEqual(["m1", "a1"]);
  });

  it("refuses to edit a copied prompt in a branch", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
      new AIMessage({ id: "a1", content: "Here is the plan." }),
    ]);

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      async (url) => {
        await call(`${url}/threads/branch-1/fork`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sourceThreadId: "thread-1", messageId: "a1" }),
        });

        return call(`${url}/threads/branch-1/rewind`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messageId: "m1" }),
        });
      },
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ code: "copied" });
  });

  it("refuses a message that is no longer live", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
    ]);

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      (url) =>
        call(`${url}/threads/thread-1/rewind`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messageId: "gone" }),
        }),
    );

    expect(response.status).toBe(404);
  });

  it("copies the plan when a branch starts at the head of the thread", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", planMessages());

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      (url) =>
        call(`${url}/threads/branch-1/fork`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sourceThreadId: "thread-1", messageId: "p1" }),
        }),
    );

    expect(response.status).toBe(200);
    expect(planOfMessages(await readCheckpoint(graphDeps(checkpointer, "branch-1")))).toEqual(
      seededPlan,
    );
  });

  it("rebuilds the plan when a branch starts before the head of the thread", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", planMessages());

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      (url) =>
        call(`${url}/threads/branch-1/fork`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sourceThreadId: "thread-1", messageId: "m1" }),
        }),
    );

    expect(response.status).toBe(200);
    expect(planOfMessages(await readCheckpoint(graphDeps(checkpointer, "branch-1")))).toBeNull();
  });

  it("keeps an earlier turn's plan when a later prompt is edited", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      ...planMessages(),
      new HumanMessage({ id: "m2", content: "Now the cache" }),
      new AIMessage({ id: "a2", content: "Here is the cache plan." }),
    ]);

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      (url) =>
        call(`${url}/threads/thread-1/rewind`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messageId: "m2" }),
        }),
    );

    expect(response.status).toBe(200);
    expect(planOfMessages(await readCheckpoint(graphDeps(checkpointer, "thread-1")))).toEqual(
      seededPlan,
    );
  });

  it("drops the plan when the prompt that set it is edited", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      ...planMessages(),
      new HumanMessage({ id: "m2", content: "Now the cache" }),
      new AIMessage({ id: "a2", content: "Here is the cache plan." }),
    ]);

    const response = await withServer(
      { store: memoryStubs().store, model: null, checkpointer },
      (url) =>
        call(`${url}/threads/thread-1/rewind`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messageId: "m1" }),
        }),
    );

    expect(response.status).toBe(200);
    expect(planOfMessages(await readCheckpoint(graphDeps(checkpointer, "thread-1")))).toBeNull();
  });
});

describe("the plan in a thread's history", () => {
  async function threadBody(checkpointer: MemorySaver, store: ReturnType<typeof memoryStubs>) {
    const response = await withServer({ store: store.store, model: null, checkpointer }, (url) =>
      call(`${url}/threads/thread-1`),
    );
    expect(response.status).toBe(200);
    return (await response.json()) as {
      messages: { role: string; parts: { type: string; input?: unknown }[] }[];
    };
  }

  it("shows the checkpoint plan on a turn that is still running", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
      new AIMessage({
        id: "p1",
        content: "",
        tool_calls: [{ id: "plan-1", name: "update_plan", args: seededPlan }],
      }),
      new ToolMessage({
        tool_call_id: "plan-1",
        name: "update_plan",
        content: JSON.stringify({ ok: true, plan: seededPlan }),
      }),
      new AIMessage({ id: "a1", content: "Working on it." }),
    ]);
    const store = memoryStubs();
    store.addRun(aRun({ id: "run-1", conversationId: "thread-1", messageId: "m1" }));

    const body = await threadBody(checkpointer, store);

    expect(body.messages.at(-1)?.parts[0]).toMatchObject({
      type: "tool-update_plan",
      toolCallId: "plan-1",
      toolName: "update_plan",
      state: "output-available",
      input: seededPlan,
    });
  });

  it("shows the checkpoint plan on a turn paused for approval", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Archive it" }),
      new AIMessage({
        id: "p1",
        content: "",
        tool_calls: [{ id: "plan-1", name: "update_plan", args: seededPlan }],
      }),
      new ToolMessage({
        tool_call_id: "plan-1",
        name: "update_plan",
        content: JSON.stringify({ ok: true, plan: seededPlan }),
      }),
      new AIMessage({ id: "a1", content: "Waiting for approval." }),
    ]);
    const store = memoryStubs();
    store.addRun(
      aRun({
        id: "run-1",
        conversationId: "thread-1",
        messageId: "m1",
        status: "awaiting_approval",
      }),
    );

    const body = await threadBody(checkpointer, store);

    expect(body.messages.at(-1)?.parts[0]).toMatchObject({
      type: "tool-update_plan",
      toolCallId: "plan-1",
      toolName: "update_plan",
      state: "output-available",
      input: seededPlan,
    });
  });

  it("keeps a completed plan on the reply that set it and not on a later reply", async () => {
    const checkpointer = new MemorySaver();
    await seedCheckpoint(checkpointer, "thread-1", [
      new HumanMessage({ id: "m1", content: "Plan the schema" }),
      new AIMessage({
        id: "p1",
        content: "",
        tool_calls: [{ id: "plan-1", name: "update_plan", args: seededPlan }],
      }),
      new ToolMessage({
        tool_call_id: "plan-1",
        name: "update_plan",
        content: JSON.stringify({ ok: true, plan: seededPlan }),
      }),
      new AIMessage({ id: "a1", content: "Here is the plan." }),
      new HumanMessage({ id: "m2", content: "Now the cache" }),
      new AIMessage({ id: "a2", content: "Here is the cache plan." }),
    ]);
    const store = memoryStubs();
    store.addRun(
      aRun({ id: "run-1", conversationId: "thread-1", messageId: "m2", status: "idle" }),
    );

    const body = await threadBody(checkpointer, store);
    const assistants = body.messages.filter((message) => message.role === "assistant");

    expect(assistants[0]?.parts[0]).toMatchObject({
      type: "tool-update_plan",
      toolName: "update_plan",
      input: seededPlan,
    });
    expect(assistants[1]?.parts.some((part) => part.type === "tool-update_plan")).toBe(false);
  });
});
