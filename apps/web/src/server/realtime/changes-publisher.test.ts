import { describe, expect, it, vi } from "vitest";

import { createChangesPublisher } from "./changes-publisher";

const batches = [{ topic: "app:org:account-9", keys: ["workspaces"] }];

describe("createChangesPublisher", () => {
  it("schedules the delivery instead of waiting for it", async () => {
    const scheduled: Array<() => void | Promise<void>> = [];
    const send = vi.fn(() => Promise.resolve("sent"));
    const publish = createChangesPublisher({
      schedule: (task) => scheduled.push(task),
      send,
      log: vi.fn(),
    });

    publish(batches);

    expect(send).not.toHaveBeenCalled();
    await scheduled[0]?.();
    expect(send).toHaveBeenCalledExactlyOnceWith(batches);
  });

  it("does not turn a scheduler that refuses the context into a failed write", () => {
    // `after()` throws outside a Server Action, Route Handler or render: a seed
    // script or a test harness builds a context too, and a committed write must
    // not become an error there.
    const log = vi.fn();
    const publish = createChangesPublisher({
      schedule: () => {
        throw new Error("after() was called outside a request");
      },
      send: vi.fn(() => Promise.resolve("sent")),
      log,
    });

    expect(() => publish(batches)).not.toThrow();
    expect(log).toHaveBeenCalledOnce();
  });

  it("warns once, however many writes cannot schedule a delivery", () => {
    const log = vi.fn();
    const publish = createChangesPublisher({
      schedule: () => {
        throw new Error("outside a request");
      },
      send: vi.fn(() => Promise.resolve("sent")),
      log,
    });

    publish(batches);
    publish(batches);

    expect(log).toHaveBeenCalledOnce();
  });

  it("swallows a delivery that rejects, so a late failure stays late", async () => {
    const scheduled: Array<() => void | Promise<void>> = [];
    const publish = createChangesPublisher({
      schedule: (task) => scheduled.push(task),
      send: () => Promise.reject(new Error("gateway is down")),
      log: vi.fn(),
    });

    publish(batches);

    await expect(Promise.resolve(scheduled[0]?.())).resolves.toBeUndefined();
  });

  it("schedules nothing for a call that declared no change", () => {
    const schedule = vi.fn();
    const publish = createChangesPublisher({
      schedule,
      send: vi.fn(() => Promise.resolve("sent")),
      log: vi.fn(),
    });

    publish([]);

    expect(schedule).not.toHaveBeenCalled();
  });
});
