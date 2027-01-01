import type { ChangeBatch } from "@v2/contracts";

export const BROADCAST_TIMEOUT_MS = 2_000;
export const BROADCAST_EVENT = "changes";
const BROADCAST_PATH = "/realtime/v1/api/broadcast";

export type BroadcastTarget = {
  url: string;
  key: string;
};

export type BroadcastOutcome = "sent" | "failed" | "skipped";

export type BroadcastOptions = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

export async function broadcastChanges(
  batches: readonly ChangeBatch[],
  target: BroadcastTarget,
  options: BroadcastOptions = {},
): Promise<BroadcastOutcome> {
  if (batches.length === 0 || target.url.trim() === "") return "skipped";

  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const url = `${target.url.replace(/\/+$/, "")}${BROADCAST_PATH}`;

  const outcomes = await Promise.all(
    batches.map(async (batch): Promise<BroadcastOutcome> => {
      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            apikey: target.key,
            authorization: `Bearer ${target.key}`,
          },
          body: JSON.stringify({
            messages: [
              {
                topic: batch.topic,
                event: BROADCAST_EVENT,
                private: true,
                payload: { keys: batch.keys, at: now().toISOString() },
              },
            ],
          }),
          signal: AbortSignal.timeout(BROADCAST_TIMEOUT_MS),
        });

        return response.ok ? "sent" : "failed";
      } catch {
        return "failed";
      }
    }),
  );

  return outcomes.every((outcome) => outcome === "sent") ? "sent" : "failed";
}
