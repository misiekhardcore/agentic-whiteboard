import { describe, expect, it } from "vitest";

import { canvasRoomStores } from "./canvas-room";
import { testDatabase } from "./test-support/database";

async function stores() {
  const database = await testDatabase();
  return canvasRoomStores(database);
}

describe("the canvas room state store in Postgres", () => {
  it("starts a room at revision 1 with nothing applied and nothing revoked", async () => {
    const { stateStore } = await stores();

    expect(await stateStore("canvas-1").read()).toEqual({
      revision: 1,
      applied: {},
      revoked: false,
    });
  });

  it("advances the revision and records the action when it applies one", async () => {
    const { stateStore } = await stores();

    expect(await stateStore("canvas-1").apply({ actionId: "call-1", mode: "server" })).toEqual({
      revision: 2,
      applied: { "call-1": 2 },
      revoked: false,
    });
    expect(await stateStore("canvas-1").read()).toEqual({
      revision: 2,
      applied: { "call-1": 2 },
      revoked: false,
    });
  });

  it("parks a client action at revision zero until the board acks it", async () => {
    const { stateStore } = await stores();

    expect(await stateStore("canvas-1").apply({ actionId: "call-1", mode: "client" })).toEqual({
      revision: 1,
      applied: { "call-1": 0 },
      revoked: false,
    });
    expect(await stateStore("canvas-1").ack({ actionId: "call-1", revision: 2 })).toEqual({
      revision: 2,
      applied: { "call-1": 2 },
      revoked: false,
    });
  });

  it("refuses an ack for a stale revision or an action that is not waiting", async () => {
    const { stateStore } = await stores();
    await stateStore("canvas-1").apply({ actionId: "call-1", mode: "client" });

    expect(await stateStore("canvas-1").ack({ actionId: "call-1", revision: 3 })).toBeNull();
    expect(await stateStore("canvas-1").ack({ actionId: "call-2", revision: 2 })).toBeNull();
    expect(await stateStore("canvas-1").read()).toEqual({
      revision: 1,
      applied: { "call-1": 0 },
      revoked: false,
    });
  });

  it("records revoke and restore", async () => {
    const { stateStore } = await stores();

    expect((await stateStore("canvas-1").revoke(true)).revoked).toBe(true);
    expect((await stateStore("canvas-1").read()).revoked).toBe(true);
    expect((await stateStore("canvas-1").revoke(false)).revoked).toBe(false);
    expect((await stateStore("canvas-1").read()).revoked).toBe(false);
  });

  it("keeps rooms apart", async () => {
    const { stateStore } = await stores();
    await stateStore("canvas-1").apply({ actionId: "call-1", mode: "server" });

    expect(await stateStore("canvas-2").read()).toEqual({
      revision: 1,
      applied: {},
      revoked: false,
    });
  });
});

describe("the canvas room lease in Postgres", () => {
  it("allows one holder, renews it and releases it", async () => {
    const { leases } = await stores();

    expect(
      await leases.acquire({ roomId: "canvas-1", holder: "instance-a", ttlSeconds: 30 }),
    ).toEqual({ ok: true });
    expect(
      await leases.acquire({ roomId: "canvas-1", holder: "instance-b", ttlSeconds: 30 }),
    ).toEqual({ ok: false, holder: "instance-a" });

    expect(
      await leases.renew({ roomId: "canvas-1", holder: "instance-a", ttlSeconds: 30 }),
    ).toEqual({ ok: true });
    expect(
      await leases.renew({ roomId: "canvas-1", holder: "instance-b", ttlSeconds: 30 }),
    ).toEqual({ ok: false });

    await leases.release({ roomId: "canvas-1", holder: "instance-a" });

    expect(
      await leases.acquire({ roomId: "canvas-1", holder: "instance-b", ttlSeconds: 30 }),
    ).toEqual({ ok: true });
  });

  it("lets another instance take over only after the lease expires", async () => {
    const { leases } = await stores();

    await leases.acquire({ roomId: "canvas-1", holder: "instance-a", ttlSeconds: -1 });

    expect(
      await leases.acquire({ roomId: "canvas-1", holder: "instance-b", ttlSeconds: 30 }),
    ).toEqual({ ok: true });
  });

  it("does not take a document room lease for a canvas room", async () => {
    const { leases } = await stores();

    await leases.acquire({ roomId: "canvas-1", holder: "instance-a", ttlSeconds: 30 });

    const database = await testDatabase();
    const docLeases = (await import("./doc-room")).docRoomStores(database).leases;
    expect(
      await docLeases.acquire({ roomId: "canvas-1", holder: "instance-b", ttlSeconds: 30 }),
    ).toEqual({ ok: true });
  });
});
