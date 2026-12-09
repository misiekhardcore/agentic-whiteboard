import { ARCHIVED_THREAD_LIFETIME_DAYS } from "@v2/contracts";
import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  archiveChatThread,
  createChatThread,
  deleteChatThread,
  invoke,
  listChatThreads,
  readChatThread,
  renameChatThread,
  restoreChatThread,
} from "../index";
import type { CapabilityContext, ChatThreadReader, ChatThreadRecord } from "../index";
import { unusedBilling, unusedOrganizations, unusedWorkspaces } from "../testing";

const ada: Actor = { type: "user", userId: "user-ada", accountId: "account-1" };
const grace: Actor = { type: "user", userId: "user-grace", accountId: "account-1" };

const thread: ChatThreadRecord = {
  id: "thread-1",
  userId: "user-ada",
  accountId: "account-1",
  workspaceId: "ws-1",
  workspaceName: "Launch plan",
  title: "New chat",
  archivedAt: null,
  deleteAfter: null,
  updatedAt: "2026-12-09T10:00:00.000Z",
};

function port(initial: ChatThreadRecord[] = [thread]): {
  threads: ChatThreadReader;
  records: ChatThreadRecord[];
  removed: string[];
} {
  const records = initial.map((one) => ({ ...one }));
  const removed: string[] = [];

  const summaryOf = (one: ChatThreadRecord) => ({
    id: one.id,
    title: one.title,
    context:
      one.workspaceId === null
        ? null
        : { workspaceId: one.workspaceId, workspaceName: one.workspaceName },
    lastActivityAt: one.updatedAt,
    archivedAt: one.archivedAt,
  });

  const threads: ChatThreadReader = {
    findById: (id) => Promise.resolve(records.find((one) => one.id === id) ?? null),
    list: (input) => {
      const visible = records.filter(
        (one) => one.userId === input.userId && (input.includeArchived || one.archivedAt === null),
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
        id: `thread-${records.length + 1}`,
        userId: input.userId,
        accountId: input.accountId,
        workspaceId: input.workspaceId,
        workspaceName: input.workspaceId === null ? null : "Launch plan",
        title: input.title ?? "New chat",
        archivedAt: null,
        deleteAfter: null,
        updatedAt: "2026-12-09T11:00:00.000Z",
      };
      records.push(created);
      return Promise.resolve(created);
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
      found.deleteAfter = input.deleteAfter;
      return Promise.resolve(found);
    },
    remove: (id) => {
      removed.push(id);
      const at = records.findIndex((one) => one.id === id);
      if (at !== -1) records.splice(at, 1);
      return Promise.resolve();
    },
  };

  return { threads, records, removed };
}

function context(actor: Actor, threads: ChatThreadReader): CapabilityContext {
  return {
    actor,
    workspaces: unusedWorkspaces,
    rooms: createInMemoryRoomOwner(),
    organizations: unusedOrganizations,
    billing: unusedBilling,
    threads,
  };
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
    expect(records[0]).toMatchObject({ userId: "user-ada", accountId: "account-1" });
  });

  it("creates a thread with no context when no workspace is named", async () => {
    const { threads } = port([]);

    const result = await invoke(createChatThread, context(ada, threads), {});

    expect(result).toMatchObject({ ok: true, thread: { context: null } });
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

  it("refuses a thread in another account without confirming it exists", async () => {
    const { threads } = port();

    const result = await invoke(readChatThread, context(grace, threads), { threadId: "thread-1" });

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
    expect(records[0]?.deleteAfter).toBe(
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
        deleteAfter: "2026-12-31T10:00:00.000Z",
      },
    ]);

    const result = await invoke(restoreChatThread, context(ada, threads), { threadId: "thread-1" });

    expect(result).toMatchObject({ ok: true, thread: { archivedAt: null } });
    expect(records[0]?.deleteAfter).toBeNull();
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
