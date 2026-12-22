import type { PendingAnnouncement } from "@v2/db/doc-room";

import type { DeliveryOutcome, PublishAnnouncement } from "./change-dispatcher";

export const BROADCAST_TIMEOUT_MS = 2_000;

export type RealtimeTarget = {
  url: string;
  key: string;
};

export function realtimeChangeSender(
  target: RealtimeTarget | null,
  options: { fetchImpl?: typeof fetch } = {},
): PublishAnnouncement {
  const fetchImpl = options.fetchImpl ?? fetch;

  return async (announcement: PendingAnnouncement): Promise<DeliveryOutcome> => {
    if (target === null || target.url.trim() === "" || target.key.trim() === "") {
      return "skipped";
    }

    try {
      const response = await fetchImpl(
        `${target.url.replace(/\/+$/, "")}/realtime/v1/api/broadcast`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            apikey: target.key,
            authorization: `Bearer ${target.key}`,
          },
          body: JSON.stringify({
            messages: [
              {
                topic: announcement.topic,
                event: "changes",
                private: true,
                payload: { keys: announcement.keys, at: announcement.at },
              },
            ],
          }),
          signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
        },
      );

      return response.ok ? "sent" : "failed";
    } catch {
      return "failed";
    }
  };
}
