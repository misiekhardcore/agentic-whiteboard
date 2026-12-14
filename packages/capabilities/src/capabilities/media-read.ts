import { z } from "zod";

import { can } from "../can";
import type { MediaRow } from "../context";
import { defineCapability } from "../define";
import { mediaStorageRefusal } from "../media/rules";
import { refusal, success } from "../result";

export const mediaRead = defineCapability<
  { id: string },
  { contentType: string; body: ReadableStream<Uint8Array> },
  MediaRow
>({
  name: "media.read",
  description: "Read one stored image as bytes, if the actor's account holds it.",
  ports: ["mediaRows", "media"],
  input: z.object({ id: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.mediaRows === undefined) return null;

    const row = await context.mediaRows.findById(input.id);
    if (row === null) return null;

    return can(context.actor, "media.read", row) ? row : null;
  },
  run: async (context, _input, row) => {
    if (context.media === undefined) {
      return refusal("unavailable", "This deployment does not store media.");
    }

    try {
      const stored = await context.media.read(row.storageKey);
      if (stored === null) {
        return refusal("not-found", "That image could not be found.");
      }

      return success({ contentType: row.contentType, body: stored.body });
    } catch (error) {
      return mediaStorageRefusal(error);
    }
  },
});
