import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { absentPorts } from "../absent-ports";
import type {
  CommentRecord,
  CommentThreadRecord,
  CommentThreadWithComments,
  WorkspaceRecord,
} from "../context";
import type { CapabilityContext } from "../index";
import { invoke } from "../invoke";

import {
  commentDelete,
  commentEdit,
  commentList,
  commentReply,
  commentThreadCreate,
  commentThreadDelete,
  commentThreadList,
  commentThreadResolve,
} from "./comment-thread";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};

const outsider: Actor = {
  memberId: "member-2",
  type: "user",
  userId: "user-2",
  organizationId: "org-2",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
  permission: "edit",
};

const thread: CommentThreadRecord = {
  id: "thread-1",
  organizationId: "org-1",
  workspaceId: "ws-1",
  surface: "document",
  blockId: null,
  anchorStart: null,
  anchorEnd: null,
  shapeId: null,
  anchorX: null,
  anchorY: null,
  anchorQuote: "quote",
  resolvedAt: null,
  createdByUserId: "user-1",
  createdAt: "2026-12-09T10:00:00.000Z",
  updatedAt: "2026-12-09T10:00:00.000Z",
};

const comment: CommentRecord = {
  id: "comment-1",
  threadId: "thread-1",
  authorUserId: "user-1",
  body: "hello",
  deletedAt: null,
  createdAt: "2026-12-09T10:00:00.000Z",
  updatedAt: "2026-12-09T10:00:00.000Z",
};

const threadWithComments: CommentThreadWithComments = { ...thread, comments: [comment] };

function makeStore(
  overrides: Partial<{
    createThread: (input: unknown) => Promise<CommentThreadRecord>;
    addComment: (input: unknown) => Promise<CommentRecord>;
    findThread: (id: string) => Promise<CommentThreadRecord | null>;
    findComment: (id: string) => Promise<CommentRecord | null>;
    listWithComments: (ws: string, surface?: string) => Promise<CommentThreadWithComments[]>;
    listComments: (id: string) => Promise<CommentRecord[]>;
    setResolved: (id: string, resolved: boolean) => Promise<CommentThreadRecord | null>;
    deleteThread: (id: string) => Promise<void>;
    editComment: (id: string, body: string) => Promise<CommentRecord | null>;
    deleteComment: (id: string) => Promise<void>;
  }> = {},
) {
  return {
    createThread: () => Promise.resolve(thread),
    addComment: () => Promise.resolve(comment),
    findThread: (id: string) => Promise.resolve(id === thread.id ? thread : null),
    findComment: (id: string) => Promise.resolve(id === comment.id ? comment : null),
    listWithComments: () => Promise.resolve([threadWithComments]),
    listComments: () => Promise.resolve([comment]),
    setResolved: () => Promise.resolve(thread),
    deleteThread: () => Promise.resolve(),
    editComment: () => Promise.resolve(comment),
    deleteComment: () => Promise.resolve(),
    ...overrides,
  };
}

function context(
  actor: Actor,
  store: ReturnType<typeof makeStore> = makeStore(),
  foundWorkspace: WorkspaceRecord | null | undefined = workspace,
): CapabilityContext {
  return {
    actor,
    workspaces: {
      ...absentPorts.workspaces,
      findById: (id: string) => Promise.resolve(id === workspace.id ? foundWorkspace : null),
    },
    commentThreads: store,
  };
}

describe("comment_thread_create", () => {
  it("creates a thread and its first comment", async () => {
    const store = makeStore();
    const result = await invoke(commentThreadCreate, context(person, store), {
      workspaceId: "ws-1",
      surface: "document",
      anchorQuote: "quote",
      body: "hello",
    });
    expect(result).toMatchObject({ ok: true });
  });

  it("refuses an unknown workspace", async () => {
    const store = makeStore();
    const result = await invoke(commentThreadCreate, context(person, store), {
      workspaceId: "ws-missing",
      surface: "document",
      anchorQuote: "quote",
      body: "hello",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("refuses another organization", async () => {
    const store = makeStore();
    const result = await invoke(commentThreadCreate, context(outsider, store), {
      workspaceId: "ws-1",
      surface: "document",
      anchorQuote: "quote",
      body: "hello",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("comment_thread_list", () => {
  it("lists threads with their comments for a workspace and surface", async () => {
    let seenSurface: string | undefined;
    const store = makeStore({
      listWithComments: (_ws, surface) => {
        seenSurface = surface;
        return Promise.resolve([threadWithComments]);
      },
    });
    const result = await invoke(commentThreadList, context(person, store), {
      workspaceId: "ws-1",
      surface: "canvas",
    });
    expect(result).toMatchObject({ ok: true, threads: [threadWithComments] });
    expect(seenSurface).toBe("canvas");
  });
  it("refuses an unknown workspace", async () => {
    const store = makeStore();
    const result = await invoke(commentThreadList, context(person, store), {
      workspaceId: "ws-missing",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("comment_thread_resolve", () => {
  it("requires approval to resolve a thread", () => {
    expect(commentThreadResolve.approval).toBe("always");
  });
  it("resolves a thread", async () => {
    const store = makeStore();
    const result = await invoke(commentThreadResolve, context(person, store), {
      threadId: "thread-1",
      resolved: true,
    });
    expect(result).toMatchObject({ ok: true });
  });
  it("refuses an unknown thread", async () => {
    const store = makeStore({ findThread: () => Promise.resolve(null) });
    const result = await invoke(commentThreadResolve, context(person, store), {
      threadId: "thread-missing",
      resolved: true,
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses when the workspace is missing", async () => {
    const result = await invoke(commentThreadResolve, context(person, makeStore(), null), {
      threadId: "thread-1",
      resolved: true,
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses another organization", async () => {
    const result = await invoke(commentThreadResolve, context(outsider, makeStore()), {
      threadId: "thread-1",
      resolved: true,
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("comment_thread_delete", () => {
  it("deletes a thread", async () => {
    const store = makeStore();
    const result = await invoke(commentThreadDelete, context(person, store), {
      threadId: "thread-1",
    });
    expect(result).toMatchObject({ ok: true });
  });
  it("refuses an unknown thread", async () => {
    const store = makeStore({ findThread: () => Promise.resolve(null) });
    const result = await invoke(commentThreadDelete, context(person, store), {
      threadId: "thread-missing",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses when the workspace is missing", async () => {
    const result = await invoke(commentThreadDelete, context(person, makeStore(), null), {
      threadId: "thread-1",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("comment_list", () => {
  it("lists the comments in a thread", async () => {
    const result = await invoke(commentList, context(person), { threadId: "thread-1" });
    expect(result).toMatchObject({ ok: true, comments: [comment] });
  });
  it("refuses an unknown thread", async () => {
    const store = makeStore({ findThread: () => Promise.resolve(null) });
    const result = await invoke(commentList, context(person, store), {
      threadId: "thread-missing",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses when the workspace is missing", async () => {
    const result = await invoke(commentList, context(person, makeStore(), null), {
      threadId: "thread-1",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses another organization", async () => {
    const result = await invoke(commentList, context(outsider), { threadId: "thread-1" });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("comment_reply", () => {
  it("replies to a thread", async () => {
    const store = makeStore();
    const result = await invoke(commentReply, context(person, store), {
      threadId: "thread-1",
      body: "reply",
    });
    expect(result).toMatchObject({ ok: true });
  });
  it("refuses an unknown thread", async () => {
    const store = makeStore({ findThread: () => Promise.resolve(null) });
    const result = await invoke(commentReply, context(person, store), {
      threadId: "thread-missing",
      body: "reply",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses when the workspace is missing", async () => {
    const result = await invoke(commentReply, context(person, makeStore(), null), {
      threadId: "thread-1",
      body: "reply",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("comment_edit", () => {
  it("edits a comment", async () => {
    const store = makeStore();
    const result = await invoke(commentEdit, context(person, store), {
      commentId: "comment-1",
      body: "edited",
    });
    expect(result).toMatchObject({ ok: true });
  });
  it("refuses an unknown comment", async () => {
    const store = makeStore({ findComment: () => Promise.resolve(null) });
    const result = await invoke(commentEdit, context(person, store), {
      commentId: "comment-missing",
      body: "edited",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses an unknown thread", async () => {
    const store = makeStore({ findThread: () => Promise.resolve(null) });
    const result = await invoke(commentEdit, context(person, store), {
      commentId: "comment-1",
      body: "edited",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses when the workspace is missing", async () => {
    const result = await invoke(commentEdit, context(person, makeStore(), null), {
      commentId: "comment-1",
      body: "edited",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("comment_delete", () => {
  it("requires approval to delete a comment", () => {
    expect(commentDelete.approval).toBe("always");
  });
  it("deletes a comment", async () => {
    const store = makeStore();
    const result = await invoke(commentDelete, context(person, store), { commentId: "comment-1" });
    expect(result).toMatchObject({ ok: true });
  });
  it("refuses an unknown comment", async () => {
    const store = makeStore({ findComment: () => Promise.resolve(null) });
    const result = await invoke(commentDelete, context(person, store), {
      commentId: "comment-missing",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses an unknown thread", async () => {
    const store = makeStore({ findThread: () => Promise.resolve(null) });
    const result = await invoke(commentDelete, context(person, store), {
      commentId: "comment-1",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
  it("refuses when the workspace is missing", async () => {
    const result = await invoke(commentDelete, context(person, makeStore(), null), {
      commentId: "comment-1",
    });
    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});
