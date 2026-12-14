import { z } from "zod";

import { AGENT_CALL } from "../agent-answer";
import { can } from "../can";
import type { MediaRow } from "../context";
import { defineCapability } from "../define";
import { mediaStorageRefusal } from "../media/rules";
import { refusal, success } from "../result";

export const mediaDelete = defineCapability<
  { id: string },
  { id: string; deleted: true },
  MediaRow | typeof AGENT_CALL
>({
  name: "media.delete",
  description: "Remove one of the actor's own uploaded images, its bytes and its row together.",
  ports: ["mediaRows", "media"],
  input: z.object({ id: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.actor.type === "agent") return AGENT_CALL;
    if (context.mediaRows === undefined) return null;

    const row = await context.mediaRows.findById(input.id);
    if (row === null) return null;

    return can(context.actor, "media.delete", row) ? row : null;
  },
  run: async (context, _input, row) => {
    if (row === AGENT_CALL) {
      return refusal("forbidden", "I cannot delete a file. Only the person who uploaded it may.");
    }

    if (context.media === undefined || context.mediaRows === undefined) {
      return refusal("unavailable", "This deployment does not store media.");
    }

    try {
      await context.media.remove(row.storageKey);
    } catch (error) {
      return mediaStorageRefusal(error);
    }

    await context.mediaRows.remove(row.id);

    return success({ id: row.id, deleted: true as const });
  },
});
