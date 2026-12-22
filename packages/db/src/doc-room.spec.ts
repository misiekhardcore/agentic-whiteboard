import type { AuditChange } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { docRoomStores } from "./doc-room";
import { testDatabase } from "./test-support/database";

async function stores() {
  const database = await testDatabase();
  return docRoomStores(database);
}

describe("the document room store", () => {
  it("starts missing, then empty once the room is provisioned", async () => {
    const { snapshots } = await stores();

    expect(await snapshots.load("doc-1")).toEqual({ exists: false, state: null });

    await snapshots.ensure("doc-1");
    expect(await snapshots.load("doc-1")).toEqual({ exists: true, state: null });
  });

  it("stores the encoded state without a second revision", async () => {
    const { snapshots } = await stores();

    await snapshots.ensure("doc-1");

    expect(await snapshots.save("doc-1", Uint8Array.from([1, 2, 3]))).toBeUndefined();

    const stored = await snapshots.load("doc-1");
    expect(stored).toMatchObject({ exists: true });
    expect(Array.from(stored.state ?? [])).toEqual([1, 2, 3]);

    await snapshots.save("doc-1", Uint8Array.from([4, 5]));
    expect(Array.from((await snapshots.load("doc-1")).state ?? [])).toEqual([4, 5]);
  });

  it("keeps rooms apart", async () => {
    const { snapshots } = await stores();

    await snapshots.ensure("doc-1");
    await snapshots.save("doc-1", Uint8Array.from([1]));

    expect(await snapshots.load("doc-2")).toEqual({ exists: false, state: null });
  });

  it("records an outbox announcement beside the snapshot and the audit rows, once per commit", async () => {
    const { snapshots, outbox } = await stores();
    await snapshots.ensure("doc-1");

    const announcement = {
      surface: "DOC",
      transactionId: "tx-1",
      topic: "app:org:org-1",
      keys: ["workspace:ws-1"],
    };
    const audit: AuditChange = {
      surface: "DOC",
      kind: "DOC_EDITED",
      organizationId: "org-1",
      workspaceId: "ws-1",
      targetSurfaceId: "doc-1",
      actorType: "PERSON",
      actorUserId: "user-1",
      requestedByUserId: null,
      approvedByUserId: null,
      outcome: "SUCCEEDED",
      durationMs: null,
      runId: null,
      proposalId: null,
      summary: { added: 1, modified: 0, removed: 0, ids: ["block-1"], totalIds: 1 },
      details: null,
      reverts: null,
      transactionId: "tx-1",
    };

    await snapshots.saveWithChanges("doc-1", Uint8Array.from([1]), [audit], announcement);
    await snapshots.saveWithChanges("doc-1", Uint8Array.from([2]), [audit], announcement);

    expect(Array.from((await snapshots.load("doc-1")).state ?? [])).toEqual([2]);
    const pending = await outbox.pending(10);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({
      surface: "DOC",
      transactionId: "tx-1",
      topic: "app:org:org-1",
      keys: ["workspace:ws-1"],
    });

    await outbox.acknowledge(pending[0]!.id);
    expect(await outbox.pending(10)).toEqual([]);
  });

  it("rolls the snapshot and audit rows back when writing the announcement fails", async () => {
    const { snapshots, outbox } = await stores();
    await snapshots.ensure("doc-1");
    await snapshots.save("doc-1", Uint8Array.from([7]));

    await expect(
      snapshots.saveWithChanges(
        "doc-1",
        Uint8Array.from([8]),
        [
          {
            surface: "NOPE",
            kind: "DOC_EDITED",
            organizationId: "org-1",
            workspaceId: "ws-1",
            targetSurfaceId: "doc-1",
            actorType: "PERSON",
            actorUserId: "user-1",
            requestedByUserId: null,
            approvedByUserId: null,
            outcome: "SUCCEEDED",
            durationMs: null,
            runId: null,
            proposalId: null,
            summary: null,
            details: null,
            reverts: null,
            transactionId: "tx-rollback",
          } as never,
        ],
        {
          surface: "DOC",
          transactionId: "tx-rollback",
          topic: "app:org:org-1",
          keys: ["workspace:ws-1"],
        },
      ),
    ).rejects.toThrow();

    expect(Array.from((await snapshots.load("doc-1")).state ?? [])).toEqual([7]);
    expect(await outbox.pending(10)).toEqual([]);
  });
});

describe("the document room lease", () => {
  it("allows one holder and names the instance that already holds the room", async () => {
    const { leases } = await stores();

    expect(await leases.acquire({ roomId: "doc-1", holder: "instance-a", ttlSeconds: 30 })).toEqual(
      {
        ok: true,
      },
    );

    expect(await leases.acquire({ roomId: "doc-1", holder: "instance-b", ttlSeconds: 30 })).toEqual(
      {
        ok: false,
        holder: "instance-a",
      },
    );

    expect(await leases.renew({ roomId: "doc-1", holder: "instance-a", ttlSeconds: 30 })).toEqual({
      ok: true,
    });
    expect(await leases.renew({ roomId: "doc-1", holder: "instance-b", ttlSeconds: 30 })).toEqual({
      ok: false,
    });

    await leases.release({ roomId: "doc-1", holder: "instance-a" });

    expect(await leases.acquire({ roomId: "doc-1", holder: "instance-b", ttlSeconds: 30 })).toEqual(
      {
        ok: true,
      },
    );
  });

  it("lets another instance take over only after the lease expires", async () => {
    const { leases } = await stores();

    await leases.acquire({ roomId: "doc-1", holder: "instance-a", ttlSeconds: -1 });

    expect(await leases.acquire({ roomId: "doc-1", holder: "instance-b", ttlSeconds: 30 })).toEqual(
      {
        ok: true,
      },
    );
  });
});
