import type { ChangeBatch } from "@v2/contracts";

/** Freshness is all that is at stake, so a broadcast waits this long at most. */
export const BROADCAST_TIMEOUT_MS = 2_000;

/** The event name a socket listens for. The payload is the keys, never rows. */
export const BROADCAST_EVENT = "changes";

export type BroadcastTarget = {
  /** The gateway's public URL, as the server dials it. */
  url: string;
  /** The server key: Realtime verifies it and it bypasses the read policy. */
  key: string;
};

export type BroadcastOutcome = "sent" | "failed" | "skipped";

export type BroadcastOptions = {
  fetchImpl?: typeof fetch;
  now?: () => Date;
};

/**
 * Posts one private batch per topic through the gateway's broadcast endpoint.
 *
 * The request is the whole delivery attempt: at most once, best effort, aborted
 * after two seconds and never thrown. A write that already committed must not
 * fail because the gateway was slow, and a missed event costs freshness, not
 * correctness — the browser re-reads through the app's own authorization.
 */
export async function broadcastChanges(
  batches: readonly ChangeBatch[],
  target: BroadcastTarget,
  options: BroadcastOptions = {},
): Promise<BroadcastOutcome> {
  if (batches.length === 0 || target.url.trim() === "") return "skipped";

  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => new Date());
  const url = `${target.url.replace(/\/+$/, "")}/realtime/v1/api/broadcast`;

  const outcomes = await Promise.all(
    batches.map(async (batch): Promise<BroadcastOutcome> => {
      try {
        const response = await fetchImpl(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            // The gateway translates the opaque key into a service-role token.
            // Realtime verifies that token and it bypasses the read policy, which
            // is what lets the server broadcast where a browser may only listen.
            apikey: target.key,
            authorization: `Bearer ${target.key}`,
          },
          body: JSON.stringify({
            messages: [
              {
                topic: batch.topic,
                event: BROADCAST_EVENT,
                // A private message reaches private channels only. Omitting the
                // flag fails silently, which is why it is asserted in a test.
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
