import { ARCHIVED_THREAD_LIFETIME_DAYS } from "@v2/contracts";
import type { Actor } from "@v2/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  archiveChatThread,
  branchChatThread,
  createChatThread,
  deleteChatThread,
  invoke,
  listChatThreads,
  readChatThread,
  renameChatThread,
  restoreChatThread,
} from "../index";
import type {
  CapabilityContext,
  ChatQueueStore,
  ChatThreadReader,
  ChatThreadRecord,
} from "../index";

const ada: Actor = {
  type: "user",
  userId: "user-ada",
  organizationId: "org-1",
  memberId: "member-ada-org1",
};
const adaElsewhere: Actor = {
  type: "user",
  userId: "user-ada",
  organizationId: "org-2",
  memberId: "member-ada-org2",
};
const grace: Actor = {
  type: "user",
  userId: "user-grace",
  organizationId: "org-1",
  memberId: "member-grace-org1",
};

const thread: ChatThreadRecord = {
  id: "thread-1",
  memberId: "member-ada-org1",
  workspaceId: "ws-1",
  workspaceName: "Launch plan",
  title: "New chat",
  branchedFromId: null,
  branchedFromMessageId: null,
  archivedAt: null,
  deletedAt: null,
  updatedAt: "2026-12-09T10:00:00.000Z",
};

function port(initial: ChatThreadRecord[] = [thread]): {
  threads: ChatThreadReader;
  records: ChatThreadRecord[];
  removed: string[];
  forked: { newThreadId: string; threadId: string; messageId: string }[];
} {
  const records = initial.map((one) => ({ ...one }));
  const removed: string[] = [];
  const forked: { newThreadId: string; threadId: string; messageId: string }[] = [];

  const summaryOf = (one: ChatThreadRecord) => ({
    id: one.id,
    title: one.title,
    context:
      one.workspaceId === null
        ? null
        : { workspaceId: one.workspaceId, workspaceName: one.workspaceName },
    lastActivityAt: one.updatedAt,
    archivedAt: one.archivedAt,
    branchedFrom:
      one.branchedFromId === null || one.branchedFromMessageId === null
        ? null
        : { threadId: one.branchedFromId, messageId: one.branchedFromMessageId },
  });

  const threads: ChatThreadReader = {
    findById: (id) => Promise.resolve(records.find((one) => one.id === id) ?? null),
    list: (input) => {
      const visible = records.filter(
        (one) =>
          one.memberId === input.memberId && (input.includeArchived || one.archivedAt === null),
      );
      return Promise.resolve({
        threads: visible.slice(0, input.limit).map(summaryOf),
        nextCursor:
          visible.length > input.limit
            ? `${visible.at(-1)?.updatedAt}|${visible.at(-1)?.id}`
            : null,
        total: visible.length,
      });
    },
    create: (input) => {
      const created: ChatThreadRecord = {
        id: input.id ?? `thread-${records.length + 1}`,
        memberId: input.memberId,
        workspaceId: input.workspaceId,
        workspaceName: input.workspaceId === null ? null : "Launch plan",
        title: input.title ?? "New chat",
        branchedFromId: input.branchedFromId ?? null,
        branchedFromMessageId: input.branchedFromMessageId ?? null,
        archivedAt: null,
        deletedAt: null,
        updatedAt: "2026-12-09T11:00:00.000Z",
      };
      records.push(created);
      return Promise.resolve(created);
    },
    fork: (input) => {
      forked.push(input);
      if (input.messageId === "missing") return Promise.resolve({ ok: false, reason: "missing" });
      if (input.messageId === "unfinished") {
        return Promise.resolve({ ok: false, reason: "unfinished" });
      }
      return Promise.resolve({ ok: true, title: "Plan the schema" });
    },
    rename: (input) => {
      const found = records.find((one) => one.id === input.id);
      if (found === undefined) return Promise.reject(new Error("missing"));
      found.title = input.title;
      return Promise.resolve(found);
    },
    setArchived: (input) => {
      const found = records.find((one) => one.id === input.id);
      if (found === undefined) return Promise.reject(new Error("missing"));
      found.archivedAt = input.archived ? "2026-12-09T11:00:00.000Z" : null;
      found.deletedAt = input.deletedAt;
      return Promise.resolve(found);
    },
    remove: (id) => {
      removed.push(id);
      const at = records.findIndex((one) => one.id === id);
      if (at !== -1) records.splice(at, 1);
      return Promise.resolve();
    },
  };

  return { threads, records, removed, forked };
}

function queues(initialCleared: string[] = []): {
  store: ChatQueueStore;
  cleared: string[];
} {
  const cleared = [...initialCleared];
  const store: ChatQueueStore = {
    read: () => Promise.resolve(null),
    add: () => Promise.resolve({ state: "missing" }),
    edit: () => Promise.resolve(null),
    remove: () => Promise.resolve(false),
    reorder: () => Promise.resolve(null),
    sendNow: () => Promise.resolve(null),
    setPaused: () => Promise.resolve(false),
    clear: (threadId) => {
      cleared.push(threadId);
      return Promise.resolve();
    },
  };
  return { store, cleared };
}

function context(
  actor: Actor,
  threads: ChatThreadReader,
  queueStore: ChatQueueStore = queues().store,
): CapabilityContext {
  return { actor, threads, queues: queueStore };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("chat.thread.create", () => {
  it("writes one thread for the person, with the workspace as its context", async () => {
    const { threads, records } = port([]);

    const result = await invoke(createChatThread, context(ada, threads), { workspaceId: "ws-1" });

    expect(result).toMatchObject({
      ok: true,
      thread: {
        title: "New chat",
        context: { workspaceId: "ws-1", workspaceName: "Launch plan" },
      },
    });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ memberId: "member-ada-org1" });
  });

  it("creates a thread with no context when no workspace is named", async () => {
    const { threads } = port([]);

    const result = await invoke(createChatThread, context(ada, threads), {});

    expect(result).toMatchObject({ ok: true, thread: { context: null } });
  });
});

describe("chat.thread.branch", () => {
  it("copies through the message into a thread that records where it came from", async () => {
    const { threads, records, forked } = port();
    const queued = queues();

    const result = await invoke(branchChatThread, context(ada, threads, queued.store), {
      threadId: "thread-1",
      messageId: "message-2",
    });

    expect(result).toMatchObject({
      ok: true,
      thread: {
        title: "Plan the schema",
        branchedFrom: { threadId: "thread-1", messageId: "message-2" },
      },
    });
    expect(forked).toHaveLength(1);
    expect(forked[0]?.threadId).toBe("thread-1");
    expect(forked[0]?.newThreadId).toBe(records[1]?.id);
    expect(records[1]).toMatchObject({
      memberId: "member-ada-org1",
      branchedFromId: "thread-1",
      branchedFromMessageId: "message-2",
    });
    expect(records[0]).toMatchObject({ title: "New chat", branchedFromId: null });
    expect(queued.cleared).toEqual(["thread-1"]);
  });

  it("refuses a message that is no longer live", async () => {
    const { threads, records } = port();

    const result = await invoke(branchChatThread, context(ada, threads), {
      threadId: "thread-1",
      messageId: "missing",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(records).toHaveLength(1);
  });

  it("refuses an unfinished reply with the wait message", async () => {
    const { threads } = port();

    const result = await invoke(branchChatThread, context(ada, threads), {
      threadId: "thread-1",
      messageId: "unfinished",
    });

    expect(result).toMatchObject({ ok: false, code: "conflict" });
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("still working");
  });

  it("refuses the agent and names the chat message actions", async () => {
    const { threads, forked } = port();
    const agent: Actor = {
      type: "agent",
      runId: "run-1",
      organizationId: "org-1",
      requestedByUserId: "user-ada",
      memberId: "member-ada-org1",
    };

    const result = await invoke(branchChatThread, context(agent, threads), {
      threadId: "thread-1",
      messageId: "message-2",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("chat message actions");
    expect(forked).toEqual([]);
  });

  it("refuses another person's thread without confirming it exists", async () => {
    const { threads } = port();

    const result = await invoke(branchChatThread, context(grace, threads), {
      threadId: "thread-1",
      messageId: "message-2",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("chat.thread.list", () => {
  it("lists the person's active threads and hides the archived ones", async () => {
    const { threads } = port([
      thread,
      {
        ...thread,
        id: "thread-archived",
        title: "Old plan",
        archivedAt: "2026-12-01T10:00:00.000Z",
      },
    ]);

    const active = await invoke(listChatThreads, context(ada, threads), {});
    expect(active).toMatchObject({ ok: true, total: 1 });
    if (!active.ok) throw new Error("expected a page");
    expect(active.threads.map((one) => one.id)).toEqual(["thread-1"]);

    const all = await invoke(listChatThreads, context(ada, threads), { includeArchived: true });
    if (!all.ok) throw new Error("expected a page");
    expect(all.threads.map((one) => one.id)).toEqual(["thread-1", "thread-archived"]);
  });

  it("answers an invalid page cursor instead of a silent empty list", async () => {
    const { threads } = port([]);

    const result = await invoke(listChatThreads, context(ada, threads), { cursor: "gone" });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("never lists another person's threads", async () => {
    const { threads } = port();

    const result = await invoke(listChatThreads, context(grace, threads), {});

    if (!result.ok) throw new Error("expected a page");
    expect(result.threads).toEqual([]);
  });

  it("never lists a thread from another organization of the same person", async () => {
    const { threads } = port();

    const result = await invoke(listChatThreads, context(adaElsewhere, threads), {});

    if (!result.ok) throw new Error("expected a page");
    expect(result.threads).toEqual([]);
  });
});

describe("chat.thread.read", () => {
  it("reads the owner's thread with its context", async () => {
    const { threads } = port();

    const result = await invoke(readChatThread, context(ada, threads), { threadId: "thread-1" });

    expect(result).toMatchObject({
      ok: true,
      thread: { id: "thread-1", title: "New chat", context: { workspaceName: "Launch plan" } },
    });
  });

  it("refuses a thread in another organization without confirming it exists", async () => {
    const { threads } = port();

    const result = await invoke(readChatThread, context(adaElsewhere, threads), {
      threadId: "thread-1",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("chat.thread.rename", () => {
  it("changes the title and nothing else", async () => {
    const { threads, records } = port();

    const result = await invoke(renameChatThread, context(ada, threads), {
      threadId: "thread-1",
      title: "  Invoicing schema  ",
    });

    expect(result).toMatchObject({ ok: true, thread: { title: "Invoicing schema" } });
    expect(records[0]).toMatchObject({
      workspaceId: "ws-1",
      archivedAt: null,
      title: "Invoicing schema",
    });
  });

  it("lets the agent name the thread it is answering in", async () => {
    const { threads, records } = port();
    const agent: Actor = {
      type: "agent",
      runId: "run-1",
      organizationId: "org-1",
      requestedByUserId: "user-ada",
      memberId: "member-ada-org1",
    };

    const result = await invoke(renameChatThread, context(agent, threads), {
      threadId: "thread-1",
      title: "Invoicing schema",
    });

    expect(result).toMatchObject({ ok: true, thread: { title: "Invoicing schema" } });
    expect(records[0]?.title).toBe("Invoicing schema");
  });

  it("refuses an agent renaming a thread that belongs to someone else", async () => {
    const { threads, records } = port();
    const agent: Actor = {
      type: "agent",
      runId: "run-1",
      organizationId: "org-1",
      requestedByUserId: "user-grace",
      memberId: "member-grace-org1",
    };

    const result = await invoke(renameChatThread, context(agent, threads), {
      threadId: "thread-1",
      title: "Not yours",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(records[0]?.title).toBe("New chat");
  });

  it("refuses an empty title", async () => {
    const { threads } = port();

    const result = await invoke(renameChatThread, context(ada, threads), {
      threadId: "thread-1",
      title: "   ",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("refuses another person's thread", async () => {
    const { threads, records } = port();

    const result = await invoke(renameChatThread, context(grace, threads), {
      threadId: "thread-1",
      title: "Mine now",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(records[0]?.title).toBe("New chat");
  });
});

describe("chat.thread.archive and restore", () => {
  it("archives with the thirty-day deletion date and hides it from the active list", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
    const { threads, records } = port();

    const result = await invoke(archiveChatThread, context(ada, threads), { threadId: "thread-1" });

    expect(result).toMatchObject({ ok: true, thread: { archivedAt: "2026-12-09T11:00:00.000Z" } });
    expect(records[0]?.deletedAt).toBe(
      new Date(
        Date.parse("2026-12-09T12:00:00.000Z") +
          ARCHIVED_THREAD_LIFETIME_DAYS * 24 * 60 * 60 * 1_000,
      ).toISOString(),
    );
  });

  it("restores the thread without a deletion date", async () => {
    const { threads, records } = port([
      {
        ...thread,
        archivedAt: "2026-12-01T10:00:00.000Z",
        deletedAt: "2026-12-31T10:00:00.000Z",
      },
    ]);

    const result = await invoke(restoreChatThread, context(ada, threads), { threadId: "thread-1" });

    expect(result).toMatchObject({ ok: true, thread: { archivedAt: null } });
    expect(records[0]?.deletedAt).toBeNull();
  });
});

describe("chat.thread.delete", () => {
  it("removes the owner's thread once", async () => {
    const { threads, removed } = port();

    const result = await invoke(deleteChatThread, context(ada, threads), { threadId: "thread-1" });

    expect(result).toEqual({ ok: true, threadId: "thread-1", deleted: true });
    expect(removed).toEqual(["thread-1"]);
  });

  it("refuses another person's thread and removes nothing", async () => {
    const { threads, removed } = port();

    const result = await invoke(deleteChatThread, context(grace, threads), {
      threadId: "thread-1",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(removed).toEqual([]);
  });
});
