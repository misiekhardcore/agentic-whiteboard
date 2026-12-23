import type { ChangeOutboxStore, PendingAnnouncement } from "@v2/db/doc-room";
import { describe, expect, it, vi } from "vitest";

import { createChangeDispatcher } from "./change-dispatcher";

function announcement(id: string): PendingAnnouncement {
  return {
    id,
    surface: "DOC",
    transactionId: `tx-${id}`,
    topic: "app:org:org-1",
    keys: ["workspace:ws-1"],
    at: "2026-12-22T10:00:00.000Z",
  };
}

function fakeOutbox(rows: PendingAnnouncement[]): {
  store: ChangeOutboxStore;
  acknowledged: string[];
  pendingRows(): PendingAnnouncement[];
} {
  const acknowledged: string[] = [];
  const delivered = new Set<string>();

  return {
    acknowledged,
    pendingRows: () => rows.filter((row) => !delivered.has(row.id)),
    store: {
      pending: (limit) =>
        Promise.resolve(rows.filter((row) => !delivered.has(row.id)).slice(0, limit)),
      acknowledge: (id) => {
        delivered.add(id);
        acknowledged.push(id);
        return Promise.resolve();
      },
    },
  };
}

describe("the change dispatcher", () => {
  it("retries a failed delivery and acknowledges the commit once it lands", async () => {
    const outbox = fakeOutbox([announcement("row-1")]);
    const send = vi.fn().mockResolvedValueOnce("failed").mockResolvedValueOnce("sent");
    const dispatcher = createChangeDispatcher({ outbox: outbox.store, send, log: () => {} });

    await dispatcher.flush();
    expect(outbox.acknowledged).toEqual([]);
    expect(outbox.pendingRows()).toHaveLength(1);

    await dispatcher.flush();
    expect(send).toHaveBeenCalledTimes(2);
    expect(outbox.acknowledged).toEqual(["row-1"]);
    expect(outbox.pendingRows()).toEqual([]);
  });

  it("publishes a delivered commit once and sends nothing new on replay", async () => {
    const outbox = fakeOutbox([announcement("row-1")]);
    const send = vi.fn().mockResolvedValue("sent");
    const dispatcher = createChangeDispatcher({ outbox: outbox.store, send, log: () => {} });

    await dispatcher.flush();
    await dispatcher.flush();

    expect(send).toHaveBeenCalledTimes(1);
    expect(outbox.acknowledged).toEqual(["row-1"]);
  });

  it("acknowledges skipped announcements when the stack has no realtime target and warns once", async () => {
    const outbox = fakeOutbox([announcement("row-1"), announcement("row-2")]);
    const send = vi.fn().mockResolvedValue("skipped");
    const log = vi.fn();
    const dispatcher = createChangeDispatcher({ outbox: outbox.store, send, log });

    await dispatcher.flush();

    expect(send).toHaveBeenCalledTimes(2);
    expect(outbox.acknowledged).toEqual(["row-1", "row-2"]);
    expect(outbox.pendingRows()).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).not.toContain("workspace:ws-1");
  });

  it("drains more than one batch and acknowledges each commit once", async () => {
    const outbox = fakeOutbox([
      announcement("row-1"),
      announcement("row-2"),
      announcement("row-3"),
    ]);
    const send = vi.fn().mockResolvedValue("sent");
    const dispatcher = createChangeDispatcher({
      outbox: outbox.store,
      send,
      batchSize: 2,
      log: () => {},
    });

    await dispatcher.flush();

    expect(send).toHaveBeenCalledTimes(3);
    expect(outbox.acknowledged).toEqual(["row-1", "row-2", "row-3"]);
  });

  it("treats a throwing publisher as a failed delivery and keeps the row", async () => {
    const outbox = fakeOutbox([announcement("row-1")]);
    const send = vi.fn().mockRejectedValue(new Error("gateway down"));
    const log = vi.fn();
    const dispatcher = createChangeDispatcher({ outbox: outbox.store, send, log });

    await dispatcher.flush();

    expect(outbox.acknowledged).toEqual([]);
    expect(outbox.pendingRows()).toHaveLength(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[0]).not.toContain("workspace:ws-1");
  });

  it("runs another pass when a commit arrives during an in-flight flush", async () => {
    const rows = [announcement("row-1")];
    const outbox = fakeOutbox(rows);
    let release: (() => void) | undefined;
    const send = vi.fn(
      () =>
        new Promise<"sent">((resolve) => {
          release = () => resolve("sent");
        }),
    );
    const dispatcher = createChangeDispatcher({ outbox: outbox.store, send, log: () => {} });

    const first = dispatcher.flush();
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(1);
    });
    rows.push(announcement("row-2"));
    dispatcher.kick();
    release?.();
    await first;

    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(2);
    });
    release?.();
    await vi.waitFor(() => {
      expect(outbox.acknowledged).toEqual(["row-1", "row-2"]);
    });
  });

  it("serializes kicks so concurrent commits do not send the same row twice", async () => {
    const outbox = fakeOutbox([announcement("row-1")]);
    let release: (() => void) | undefined;
    const send = vi.fn(
      () =>
        new Promise<"sent">((resolve) => {
          release = () => resolve("sent");
        }),
    );
    const dispatcher = createChangeDispatcher({ outbox: outbox.store, send, log: () => {} });

    const first = dispatcher.flush();
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(1);
    });
    const second = dispatcher.flush();
    release?.();
    await Promise.all([first, second]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(outbox.acknowledged).toEqual(["row-1"]);
  });

  it("logs an outbox failure through the default logger", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const outbox = fakeOutbox([]);
      const store: ChangeOutboxStore = {
        ...outbox.store,
        pending: () => Promise.reject(new Error("db down")),
      };
      const dispatcher = createChangeDispatcher({ outbox: store, send: vi.fn() });

      await dispatcher.flush();

      expect(warn).toHaveBeenCalledWith("the change outbox failed: db down");
    } finally {
      warn.mockRestore();
    }
  });

  it("drains on a timer until stopped", async () => {
    const rows = [announcement("row-1")];
    const outbox = fakeOutbox(rows);
    const send = vi.fn().mockResolvedValue("sent");
    const dispatcher = createChangeDispatcher({
      outbox: outbox.store,
      send,
      intervalMs: 10,
      log: () => {},
    });

    dispatcher.start();
    dispatcher.start();
    await vi.waitFor(() => {
      expect(send).toHaveBeenCalledTimes(1);
    });
    rows.push(announcement("row-2"));
    await vi.waitFor(() => {
      expect(outbox.acknowledged).toEqual(["row-1", "row-2"]);
    });
    dispatcher.stop();
    dispatcher.stop();

    rows.push(announcement("row-3"));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(send).toHaveBeenCalledTimes(2);
  });
});
