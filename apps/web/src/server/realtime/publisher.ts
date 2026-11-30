import type { ChangesPublisher } from "@v2/capabilities";
import { after } from "next/server";

import { readAppConfig } from "../config/appConfig";

import { broadcastChanges } from "./broadcast";
import { createChangesPublisher } from "./changes-publisher";

let publisher: ChangesPublisher | null = null;
let warned = false;

/**
 * The app's publication port: `after()` schedules the broadcast once the
 * response is on its way, and a failed delivery is logged once rather than per
 * write. It is cached because it closes over nothing request-specific — the
 * actor is already baked into the batches by `invoke`.
 */
export function changesPublisher(): ChangesPublisher {
  if (publisher !== null) return publisher;

  const config = readAppConfig();

  publisher = createChangesPublisher({
    schedule: (task) => {
      after(task);
    },
    send: async (batches) => {
      const outcome = await broadcastChanges(batches, {
        url: config.supabase.realtimeUrl,
        key: config.supabase.secretKey,
      });

      if (outcome !== "sent" && !warned) {
        warned = true;
        console.warn(
          "[realtime] change broadcasts are not being delivered; every page still renders from the database and focus still refreshes it",
        );
      }

      return outcome;
    },
  });

  return publisher;
}
