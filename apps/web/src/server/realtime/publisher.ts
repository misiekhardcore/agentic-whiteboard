import type { ChangesPublisher } from "@v2/capabilities";
import { after } from "next/server";

import { readAppConfig } from "../config/appConfig";

import { broadcastChanges } from "./broadcast";
import { createChangesPublisher } from "./changes-publisher";

let publisher: ChangesPublisher | null = null;
let warned = false;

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
