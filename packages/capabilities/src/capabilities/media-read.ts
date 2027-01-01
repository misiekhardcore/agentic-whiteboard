import { z } from "zod";

import { can } from "../can";
import type { MediaRow } from "../context";
import { defineCapability } from "../define";
import { success } from "../result";

export const mediaRead = defineCapability<{ id: string }, { row: MediaRow }, MediaRow>({
  name: "media_read",
  description: "Resolve one stored image the actor may read, for the media delivery path.",
  input: z.object({ id: z.string().min(1) }),
  authorize: async (context, input) => {
    if (context.mediaRows === undefined) return null;

    const row = await context.mediaRows.findById(input.id);
    if (row === null) return null;

    return can(context.actor, "media_read", row) ? row : null;
  },
  run: (_context, _input, row) => Promise.resolve(success({ row })),
});
