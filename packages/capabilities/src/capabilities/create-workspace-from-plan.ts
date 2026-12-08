import { WORKSPACE_STATUSES } from "@v2/contracts";
import type { DocBlockWrite } from "@v2/contracts";
import { z } from "zod";

import { can } from "../can";
import { defineCapability } from "../define";
import { roomRefusal, success } from "../result";

import { blockIdFor, blockWriteSchema, idempotencyKeySchema } from "./doc-write";

export const MAX_PLAN_BLOCKS = 40;

export const createWorkspaceFromPlan = defineCapability<
  {
    name: string;
    status?: (typeof WORKSPACE_STATUSES)[number];
    outline: { kind: "paragraph" | "heading"; level: number | null; text: string }[];
    idempotencyKey: string;
  },
  { workspace: { id: string; name: string; status: string }; applied: number },
  { accountId: string }
>({
  name: "workspace.createFromPlan",
  description:
    "Create a workspace in the person's active account from a described project: its name, its stage and the first document outline. Use it when the person asks for a project to be set up; the workspace opens with its document.",
  input: z.object({
    name: z.string().trim().min(1).max(120),
    status: z.enum(WORKSPACE_STATUSES).optional(),
    outline: z.array(blockWriteSchema).min(1).max(MAX_PLAN_BLOCKS),
    idempotencyKey: idempotencyKeySchema,
  }),
  output: z.object({
    workspace: z.object({ id: z.string(), name: z.string(), status: z.string() }),
    applied: z.number().int().nonnegative(),
  }),
  authorize: (context) => {
    const resource = { accountId: context.actor.accountId, archived: false };
    return can(context.actor, "workspace.write", resource)
      ? { accountId: resource.accountId }
      : null;
  },
  run: async (context, input, scope) => {
    const workspace = await context.workspaces.create({
      accountId: scope.accountId,
      name: input.name,
      createdBy: context.actor.type === "user" ? context.actor.userId : null,
      ...(input.status === undefined ? {} : { status: input.status }),
    });

    let applied = 0;

    for (const [index, block] of input.outline.entries()) {
      const key = `${input.idempotencyKey}-${index + 1}`.slice(0, 80);
      const docBlock: DocBlockWrite = {
        id: blockIdFor(key),
        kind: block.kind,
        level: block.kind === "paragraph" ? null : block.level,
        text: block.text,
      };

      try {
        const result = await context.rooms.apply({
          room: { kind: "doc", id: workspace.docRoomId, accountId: scope.accountId },
          actor: context.actor,
          idempotencyKey: key,
          ops: [{ kind: "append-block", payload: { block: docBlock } }],
        });
        applied += result.applied;
      } catch (error) {
        return roomRefusal(error, "document");
      }
    }

    return success({
      workspace: { id: workspace.id, name: workspace.name, status: workspace.status },
      applied,
    });
  },
  changes: () => [{ key: "workspaces", scope: "account" }],
});
