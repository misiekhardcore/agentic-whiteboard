import { CHANGE_KEYS } from "@v2/contracts";
import { z } from "zod";

import { can, type WorkspaceAction } from "../can";
import type {
  CapabilityContext,
  CommentRecord,
  CommentThreadRecord,
  CommentThreadWithComments,
  WorkspaceRecord,
} from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

const surfaceSchema = z.enum(["document", "canvas"]);

const commentChanges = () => [{ key: CHANGE_KEYS.comments, scope: "organization" as const }];

async function authorizedWorkspace(
  context: CapabilityContext,
  workspaceId: string,
  action: WorkspaceAction,
): Promise<WorkspaceRecord | null> {
  const workspace = await context.workspaces?.findById(workspaceId);
  if (workspace === null || workspace === undefined) return null;
  return can(context.actor, action, workspace) ? workspace : null;
}

async function threadWorkspace(
  context: CapabilityContext,
  threadId: string,
  action: WorkspaceAction,
): Promise<WorkspaceRecord | null> {
  const thread = await context.commentThreads?.findThread(threadId);
  if (thread === null || thread === undefined) return null;
  return authorizedWorkspace(context, thread.workspaceId, action);
}

async function commentWorkspace(
  context: CapabilityContext,
  commentId: string,
  action: WorkspaceAction,
): Promise<WorkspaceRecord | null> {
  const found = await context.commentThreads?.findComment(commentId);
  if (found === null || found === undefined) return null;
  return threadWorkspace(context, found.threadId, action);
}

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
  authorize: (context, input) => authorizedWorkspace(context, input.workspaceId, "workspace_write"),
  run: async (context, input, workspace) => {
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

    const created = await context.commentThreads.addComment({
      threadId: thread.id,
      authorUserId: context.actor.userId,
      body: input.body,
    });

    return success({ thread, comment: { id: created.id, body: created.body } });
  },
  changes: commentChanges,
});

export const commentThreadList = defineCapability<
  { workspaceId: string; surface?: z.infer<typeof surfaceSchema> },
  { threads: CommentThreadWithComments[] },
  WorkspaceRecord
>({
  name: "comment_thread_list",
  description: "List comment threads in a workspace.",
  surface: "WORKSPACE",
  input: z.object({
    workspaceId: z.string().min(1),
    surface: surfaceSchema.optional(),
  }),
  authorize: (context, input) => authorizedWorkspace(context, input.workspaceId, "workspace_read"),
  run: async (context, input) => {
    const threads = await context.commentThreads.listWithComments(input.workspaceId, input.surface);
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
  authorize: (context, input) => threadWorkspace(context, input.threadId, "workspace_write"),
  run: async (context, input) => {
    const thread = await context.commentThreads.setResolved(input.threadId, input.resolved);
    return success({ thread });
  },
  approval: "always",
  changes: commentChanges,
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
  authorize: (context, input) => threadWorkspace(context, input.threadId, "workspace_write"),
  run: async (context, input) => {
    await context.commentThreads.deleteThread(input.threadId);
    return success({ deleted: true });
  },
  approval: "always",
  ownerRecordsChange: true,
  changes: commentChanges,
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
  authorize: (context, input) => threadWorkspace(context, input.threadId, "workspace_read"),
  run: async (context, input) => {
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
  authorize: (context, input) => threadWorkspace(context, input.threadId, "workspace_write"),
  run: async (context, input) => {
    const created = await context.commentThreads.addComment({
      threadId: input.threadId,
      authorUserId: context.actor.userId,
      body: input.body,
    });
    return success({ comment: created });
  },
  changes: commentChanges,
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
  authorize: (context, input) => commentWorkspace(context, input.commentId, "workspace_write"),
  run: async (context, input) => {
    const comment = await context.commentThreads.editComment(input.commentId, input.body);
    return success({ comment });
  },
  changes: commentChanges,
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
  authorize: (context, input) => commentWorkspace(context, input.commentId, "workspace_write"),
  run: async (context, input) => {
    await context.commentThreads.deleteComment(input.commentId);
    return success({ deleted: true });
  },
  approval: "always",
  changes: commentChanges,
});
