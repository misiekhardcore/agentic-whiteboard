import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import type { CommentRecord, CommentThreadRecord, WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { refusal, success } from "../result";

const surfaceSchema = z.enum(["document", "canvas"]);

export const commentThreadCreate = defineCapability<
  {
    workspaceId: string;
    surface: z.infer<typeof surfaceSchema>;
    blockId?: string | null;
    anchorStart?: string | null;
    anchorEnd?: string | null;
    shapeId?: string | null;
    anchorX?: number | null;
    anchorY?: number | null;
    anchorQuote: string;
    body: string;
  },
  { thread: CommentThreadRecord; comment: { id: string; body: string } },
  WorkspaceRecord
>({
  name: "comment_thread_create",
  description: "Create a comment thread anchored to a document passage or canvas point.",
  surface: "WORKSPACE",
  input: z.object({
    workspaceId: z.string().min(1),
    surface: surfaceSchema,
    blockId: z.string().nullable().optional(),
    anchorStart: z.string().nullable().optional(),
    anchorEnd: z.string().nullable().optional(),
    shapeId: z.string().nullable().optional(),
    anchorX: z.number().nullable().optional(),
    anchorY: z.number().nullable().optional(),
    anchorQuote: z.string().min(1),
    body: z.string().min(1),
  }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces?.findById(input.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_write", workspace) ? workspace : null;
  },
  run: async (context, input, workspace) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }

    const thread = await context.commentThreads.createThread({
      organizationId: workspace.organizationId,
      workspaceId: workspace.id,
      surface: input.surface,
      blockId: input.blockId,
      anchorStart: input.anchorStart,
      anchorEnd: input.anchorEnd,
      shapeId: input.shapeId,
      anchorX: input.anchorX,
      anchorY: input.anchorY,
      anchorQuote: input.anchorQuote,
      createdByUserId: context.actor.userId,
    });

    const createdComment = await context.commentThreads.addComment({
      threadId: thread.id,
      authorUserId: context.actor.userId,
      body: input.body,
    });

    return success({ thread, comment: { id: createdComment.id, body: createdComment.body } });
  },
  changes: (output) => {
    void output;
    return [{ key: CHANGE_KEYS.comments, scope: "organization" }];
  },
});

export const commentThreadList = defineCapability<
  { workspaceId: string; surface?: z.infer<typeof surfaceSchema> },
  { threads: CommentThreadRecord[] },
  WorkspaceRecord
>({
  name: "comment_thread_list",
  description: "List comment threads in a workspace.",
  surface: "WORKSPACE",
  input: z.object({
    workspaceId: z.string().min(1),
    surface: surfaceSchema.optional(),
  }),
  authorize: async (context, input) => {
    const workspace = await context.workspaces?.findById(input.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_read", workspace) ? workspace : null;
  },
  run: async (context, input) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }
    const threads = await context.commentThreads.listForWorkspace(input.workspaceId, input.surface);
    return success({ threads });
  },
});

export const commentThreadResolve = defineCapability<
  { threadId: string; resolved: boolean },
  { thread: CommentThreadRecord | null },
  WorkspaceRecord
>({
  name: "comment_thread_resolve",
  description: "Resolve or reopen a comment thread.",
  surface: "WORKSPACE",
  input: z.object({
    threadId: z.string().min(1),
    resolved: z.boolean(),
  }),
  authorize: async (context, input) => {
    const thread = await context.commentThreads?.findThread(input.threadId);
    if (thread === null || thread === undefined) return null;
    const workspace = await context.workspaces?.findById(thread.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_write", workspace) ? workspace : null;
  },
  run: async (context, input) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }
    const thread = await context.commentThreads.setResolved(input.threadId, input.resolved);
    return success({ thread });
  },
  changes: (output) => {
    void output;
    return [{ key: CHANGE_KEYS.comments, scope: "organization" }];
  },
});

export const commentThreadDelete = defineCapability<
  { threadId: string },
  { deleted: boolean },
  WorkspaceRecord
>({
  name: "comment_thread_delete",
  description: "Delete a comment thread.",
  surface: "WORKSPACE",
  input: z.object({ threadId: z.string().min(1) }),
  authorize: async (context, input) => {
    const thread = await context.commentThreads?.findThread(input.threadId);
    if (thread === null || thread === undefined) return null;
    const workspace = await context.workspaces?.findById(thread.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_write", workspace) ? workspace : null;
  },
  run: async (context, input) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }
    await context.commentThreads.deleteThread(input.threadId);
    return success({ deleted: true, threadId: input.threadId });
  },
  approval: "always",
  ownerRecordsChange: true,
  changes: (output) => {
    void output;
    return [{ key: CHANGE_KEYS.comments, scope: "organization" }];
  },
});

export const commentList = defineCapability<
  { threadId: string },
  { comments: CommentRecord[] },
  WorkspaceRecord
>({
  name: "comment_list",
  description: "List the comments in a thread.",
  surface: "WORKSPACE",
  input: z.object({ threadId: z.string().min(1) }),
  authorize: async (context, input) => {
    const thread = await context.commentThreads?.findThread(input.threadId);
    if (thread === null || thread === undefined) return null;
    const workspace = await context.workspaces?.findById(thread.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_read", workspace) ? workspace : null;
  },
  run: async (context, input) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }
    const comments = await context.commentThreads.listComments(input.threadId);
    return success({ comments });
  },
});

export const commentReply = defineCapability<
  { threadId: string; body: string },
  { comment: CommentRecord },
  WorkspaceRecord
>({
  name: "comment_reply",
  description: "Reply to a comment thread.",
  surface: "WORKSPACE",
  input: z.object({ threadId: z.string().min(1), body: z.string().min(1) }),
  authorize: async (context, input) => {
    const thread = await context.commentThreads?.findThread(input.threadId);
    if (thread === null || thread === undefined) return null;
    const workspace = await context.workspaces?.findById(thread.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_write", workspace) ? workspace : null;
  },
  run: async (context, input) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }
    const created = await context.commentThreads.addComment({
      threadId: input.threadId,
      authorUserId: context.actor.userId,
      body: input.body,
    });
    return success({ comment: created });
  },
  changes: (output) => {
    void output;
    return [{ key: CHANGE_KEYS.comments, scope: "organization" }];
  },
});

export const commentEdit = defineCapability<
  { commentId: string; body: string },
  { comment: CommentRecord | null },
  WorkspaceRecord
>({
  name: "comment_edit",
  description: "Edit a comment.",
  surface: "WORKSPACE",
  input: z.object({ commentId: z.string().min(1), body: z.string().min(1) }),
  authorize: async (context, input) => {
    const found = await context.commentThreads?.findComment(input.commentId);
    if (found === null || found === undefined) return null;
    const thread = await context.commentThreads?.findThread(found.threadId);
    if (thread === null || thread === undefined) return null;
    const workspace = await context.workspaces?.findById(thread.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_write", workspace) ? workspace : null;
  },
  run: async (context, input) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }
    const comment = await context.commentThreads.editComment(input.commentId, input.body);
    return success({ comment });
  },
  changes: (output) => {
    void output;
    return [{ key: CHANGE_KEYS.comments, scope: "organization" }];
  },
});

export const commentDelete = defineCapability<
  { commentId: string },
  { deleted: boolean },
  WorkspaceRecord
>({
  name: "comment_delete",
  description: "Delete a comment.",
  surface: "WORKSPACE",
  input: z.object({ commentId: z.string().min(1) }),
  authorize: async (context, input) => {
    const found = await context.commentThreads?.findComment(input.commentId);
    if (found === null || found === undefined) return null;
    const thread = await context.commentThreads?.findThread(found.threadId);
    if (thread === null || thread === undefined) return null;
    const workspace = await context.workspaces?.findById(thread.workspaceId);
    if (workspace === null || workspace === undefined) return null;
    return can(context.actor, "workspace_write", workspace) ? workspace : null;
  },
  run: async (context, input) => {
    if (context.commentThreads === undefined) {
      return refusal("unavailable", "Comment threads are unavailable.");
    }
    await context.commentThreads.deleteComment(input.commentId);
    return success({ deleted: true });
  },
  changes: (output) => {
    void output;
    return [{ key: CHANGE_KEYS.comments, scope: "organization" }];
  },
});
