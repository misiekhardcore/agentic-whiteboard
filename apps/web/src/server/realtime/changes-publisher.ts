import type { ChangesPublisher } from "@v2/capabilities";
import type { ChangeBatch } from "@v2/contracts";

export type Schedule = (task: () => Promise<void> | void) => void;

export type ChangesPublisherOptions = {
  schedule: Schedule;
  send: (batches: readonly ChangeBatch[]) => unknown;
  log?: (message: string) => void;
};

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
