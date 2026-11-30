import type { ChangesPublisher } from "@v2/capabilities";
import type { ChangeBatch } from "@v2/contracts";

export type Schedule = (task: () => Promise<void> | void) => void;

export type ChangesPublisherOptions = {
  /** Schedules work after the response. `after()` in the app; a fake in tests. */
  schedule: Schedule;
  send: (batches: readonly ChangeBatch[]) => unknown;
  log?: (message: string) => void;
};

/**
 * Wraps scheduling so a context built outside a request never turns a committed
 * write into an error.
 *
 * `after()` is only valid inside a Server Action, a Route Handler or a render.
 * A seed script, a migration and a test harness build the same context, so the
 * scheduling call is guarded and warns once; the delivery callback swallows its
 * own failure. Nothing here is awaited by the caller.
 */
export function createChangesPublisher({
  schedule,
  send,
  log = (message) => console.warn(message),
}: ChangesPublisherOptions): ChangesPublisher {
  let warned = false;

  return (batches) => {
    if (batches.length === 0) return;

    try {
      schedule(() =>
        Promise.resolve(send(batches)).then(
          () => undefined,
          () => undefined,
        ),
      );
    } catch (error) {
      if (!warned) {
        warned = true;
        log(
          `[realtime] could not schedule the change broadcast: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  };
}
