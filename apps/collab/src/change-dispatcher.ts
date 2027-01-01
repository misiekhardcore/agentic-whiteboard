import type { ChangeOutboxStore, PendingAnnouncement } from "@v2/db/doc-room";

export type DeliveryOutcome = "sent" | "failed" | "skipped";

export type PublishAnnouncement = (announcement: PendingAnnouncement) => Promise<DeliveryOutcome>;

export type ChangeDispatcher = {
  kick(): void;
  flush(): Promise<void>;
  start(): void;
  stop(): void;
};

export function createChangeDispatcher({
  outbox,
  send,
  intervalMs = 1_000,
  batchSize = 50,
  log = (message: string) => console.warn(message),
}: {
  outbox: ChangeOutboxStore;
  send: PublishAnnouncement;
  intervalMs?: number;
  batchSize?: number;
  log?: (message: string) => void;
}): ChangeDispatcher {
  let running: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;
  let warned = false;
  let skippedWarned = false;
  let queuedKick = false;

  async function drain(): Promise<void> {
    let failed = false;

    while (!failed) {
      const rows = await outbox.pending(batchSize);
      if (rows.length === 0) break;

      for (const row of rows) {
        let outcome: DeliveryOutcome;
        try {
          outcome = await send(row);
        } catch {
          outcome = "failed";
        }

        if (outcome === "failed") {
          failed = true;
          continue;
        }

        if (outcome === "skipped" && !skippedWarned) {
          skippedWarned = true;
          log("realtime is not configured; change announcements are acknowledged without sending");
        }

        try {
          await outbox.acknowledge(row.id);
        } catch {
          failed = true;
        }
      }

      if (rows.length < batchSize) break;
    }

    if (failed) {
      if (!warned) {
        warned = true;
        log("a change announcement was not delivered; it stays queued for retry");
      }
      return;
    }

    warned = false;
  }

  function flush(): Promise<void> {
    if (running !== null) return running;

    running = drain()
      .catch((error: unknown) => {
        log(
          `the change outbox failed: ${error instanceof Error ? error.message : "unknown error"}`,
        );
      })
      .finally(() => {
        running = null;
        if (queuedKick) {
          queuedKick = false;
          void flush();
        }
      });

    return running;
  }

  return {
    kick() {
      if (running !== null) {
        queuedKick = true;
        return;
      }
      void flush();
    },

    flush,

    start() {
      if (timer !== null) return;
      timer = setInterval(() => {
        void flush();
      }, intervalMs);
      timer.unref();
      void flush();
    },

    stop() {
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
