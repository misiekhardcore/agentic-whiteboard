import { z } from "zod";

import { AGENT_CALL } from "../agent-answer";
import { can, workspaceReadOnly } from "../can";
import type { WorkspaceRecord } from "../context";
import { defineCapability } from "../define";
import { mediaStorageRefusal, mediaUploadRefusal, sniffedTypeOf } from "../media/rules";
import { refusal, success } from "../result";

export const mediaCreate = defineCapability<
  { workspaceId: string; contentType: string; bytes: ArrayBuffer },
  { id: string },
  WorkspaceRecord | typeof AGENT_CALL
>({
  name: "media.create",
  description: "Store one image for a workspace; its type and size are judged on the bytes.",
  input: z.object({
    workspaceId: z.string().min(1),
    contentType: z.string().min(1),
    bytes: z.any(),
  }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;

    const workspace = await context.workspaces.findById(input.workspaceId);
    if (workspace === null) return null;

    return can(context.actor, "workspace.write", workspace) ? workspace : null;
  },
  run: async (context, input, workspace) => {
    if (workspace === AGENT_CALL || context.actor.type !== "user") {
      return refusal(
        "forbidden",
        "I cannot upload a file. The bytes are the person's to choose, so paste or drop the image into the document and I will use what it stores.",
      );
    }

    if (workspaceReadOnly(workspace)) {
      return refusal("read-only", "This workspace is archived and it refuses new files.");
    }

    if (context.media === undefined || context.mediaRows === undefined) {
      return refusal("unavailable", "This deployment does not store media.");
    }

    if (!(input.bytes instanceof ArrayBuffer)) {
      return refusal("invalid-input", "Attach the bytes of the file to store.");
    }

    const rejected = mediaUploadRefusal({ declaredType: input.contentType, bytes: input.bytes });
    if (rejected !== null) return rejected;

    const id = crypto.randomUUID();
    const contentType = sniffedTypeOf(input.bytes) ?? input.contentType;

    try {
      await context.media.put({ key: id, body: input.bytes, contentType });
    } catch (error) {
      return mediaStorageRefusal(error);
    }

    try {
      await context.mediaRows.insert({
        id,
        uploadedByUserId: context.actor.userId,
        accountId: workspace.accountId,
        contentType,
        byteSize: input.bytes.byteLength,
        storageKey: id,
      });
    } catch {
      await context.media.remove(id).catch(() => undefined);
      return refusal("unavailable", "The file could not be saved. Nothing was stored; try again.");
    }

    return success({ id });
  },
});
