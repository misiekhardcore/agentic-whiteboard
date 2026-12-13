import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { CapabilityContext, WorkspaceReader, WorkspaceSummaryRecord } from "../context";
import { invoke, listWorkspaces } from "../index";
import { unusedBilling, unusedOrganizations, unusedWorkspaces, unusedThreads } from "../testing";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

function summary(overrides: Partial<WorkspaceSummaryRecord> = {}): WorkspaceSummaryRecord {
  return {
    id: "ws-1",
    name: "Activation",
    description: "The onboarding flow.",
    status: "PLANNING",
    position: 0,
    surfaces: ["doc"],
    lastActivityAt: "2026-11-20T09:00:00.000Z",
    touchedBy: "Ada",
    creator: "Ada",
    archivedAt: null,
    ...overrides,
  };
}

function context(actor: Actor, workspaces: Partial<WorkspaceReader> = {}): CapabilityContext {
  return {
    actor,
    workspaces: { ...unusedWorkspaces, ...workspaces },
    rooms: createInMemoryRoomOwner(),
    organizations: unusedOrganizations,
    billing: unusedBilling,
    threads: unusedThreads,
  };
}

describe("workspace.list", () => {
  it("reads the actor's account and puts the newest activity first", async () => {
    const list = vi.fn(() =>
      Promise.resolve([
        summary({ id: "old", lastActivityAt: "2026-11-01T09:00:00.000Z" }),
        summary({ id: "new", lastActivityAt: "2026-11-27T09:00:00.000Z" }),
        summary({ id: "middle", lastActivityAt: "2026-11-20T09:00:00.000Z" }),
      ]),
    );

    const result = await invoke(listWorkspaces, context(person, { list }), {});

    if (!result.ok) throw new Error("expected the index to be read");
    expect(list).toHaveBeenCalledWith("account-1", { includeArchived: false });
    expect(result.workspaces.map((workspace) => workspace.id)).toEqual(["new", "middle", "old"]);
  });

  it("carries the card's facts: stage, surfaces, preview and who touched it", async () => {
    const result = await invoke(
      listWorkspaces,
      context(person, { list: () => Promise.resolve([summary()]) }),
      {},
    );

    if (!result.ok) throw new Error("expected the index to be read");
    expect(result.workspaces[0]).toEqual({
      id: "ws-1",
      name: "Activation",
      description: "The onboarding flow.",
      status: "PLANNING",
      position: 0,
      surfaces: ["doc"],
      lastActivityAt: "2026-11-20T09:00:00.000Z",
      touchedBy: "Ada",
      creator: "Ada",
      archivedAt: null,
    });
  });

  it("carries both surfaces when a workspace has a canvas as well as a document", async () => {
    const result = await invoke(
      listWorkspaces,
      context(person, {
        list: () => Promise.resolve([summary({ surfaces: ["doc", "canvas"] })]),
      }),
      {},
    );

    if (!result.ok) throw new Error("expected the index to be read");
    expect(result.workspaces[0]?.surfaces).toEqual(["doc", "canvas"]);
  });

  it("marks a workspace that is archived in the index", async () => {
    const result = await invoke(
      listWorkspaces,
      context(person, {
        list: () =>
          Promise.resolve([summary({ id: "archived-1", archivedAt: "2026-11-01T09:00:00.000Z" })]),
      }),
      { includeArchived: true },
    );

    if (!result.ok) throw new Error("expected the index to be read");
    expect(result.workspaces[0]?.archivedAt).toBe("2026-11-01T09:00:00.000Z");
  });

  it("passes includeArchived to the reader, and leaves archived workspaces out by default", async () => {
    const list = vi.fn(() => Promise.resolve([]));

    await invoke(listWorkspaces, context(person, { list }), {});
    await invoke(listWorkspaces, context(person, { list }), { includeArchived: true });

    expect(list).toHaveBeenNthCalledWith(1, "account-1", { includeArchived: false });
    expect(list).toHaveBeenNthCalledWith(2, "account-1", { includeArchived: true });
  });

  it("refuses an includeArchived flag that is not a boolean", async () => {
    const result = await invoke(
      listWorkspaces,
      context(person, { list: () => Promise.resolve([]) }),
      { includeArchived: "only" },
    );

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("is available to the agent, scoped to the account it acts for", async () => {
    const list = vi.fn(() => Promise.resolve([summary()]));

    const result = await invoke(listWorkspaces, context(agent, { list }), {});

    expect(result.ok).toBe(true);
    expect(list).toHaveBeenCalledWith("account-1", { includeArchived: false });
  });

  it("returns one page, the cursor for the rest and how many rows there are", async () => {
    const rows = many(25);
    const contextWith = context(person, { list: () => Promise.resolve(rows) });

    const first = await invoke(listWorkspaces, contextWith, {});

    if (!first.ok) throw new Error("expected the index to be read");
    expect(first.workspaces).toHaveLength(20);
    expect(first.total).toBe(25);
    expect(first.workspaces[0]?.id).toBe("ws-24");
    expect(typeof first.nextCursor).toBe("string");

    const second = await invoke(listWorkspaces, contextWith, { cursor: first.nextCursor ?? "" });

    if (!second.ok) throw new Error("expected the second page to be read");
    expect(second.workspaces.map((workspace) => workspace.id)).toEqual([
      "ws-4",
      "ws-3",
      "ws-2",
      "ws-1",
      "ws-0",
    ]);
    expect(second.nextCursor).toBeNull();
  });

  it("honours a page size the caller names, up to the cap", async () => {
    const contextWith = context(person, { list: () => Promise.resolve(many(25)) });

    const five = await invoke(listWorkspaces, contextWith, { limit: 5 });
    const tooBig = await invoke(listWorkspaces, contextWith, { limit: 51 });

    if (!five.ok) throw new Error("expected the page to be read");
    expect(five.workspaces).toHaveLength(5);
    expect(tooBig).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("continues after a cursor whose row is gone", async () => {
    const rows = many(25);
    let read: WorkspaceSummaryRecord[] = rows;
    const contextWith = context(person, { list: () => Promise.resolve(read) });

    const first = await invoke(listWorkspaces, contextWith, {});
    if (!first.ok) throw new Error("expected the index to be read");

    read = rows.filter((row) => row.id !== "ws-5");
    const second = await invoke(listWorkspaces, contextWith, { cursor: first.nextCursor ?? "" });

    if (!second.ok) throw new Error("expected the second page to be read");
    expect(second.workspaces.map((workspace) => workspace.id)).toEqual([
      "ws-4",
      "ws-3",
      "ws-2",
      "ws-1",
      "ws-0",
    ]);
  });

  it("abbreviates a description longer than a card's line", async () => {
    const long = summary({ description: "d".repeat(400) });

    const result = await invoke(
      listWorkspaces,
      context(person, { list: () => Promise.resolve([long]) }),
      {},
    );

    if (!result.ok) throw new Error("expected the index to be read");
    expect(result.workspaces[0]?.description).toHaveLength(280);
    expect(result.workspaces[0]?.description?.endsWith("…")).toBe(true);
  });

  it("refuses a cursor it cannot read", async () => {
    const result = await invoke(
      listWorkspaces,
      context(person, { list: () => Promise.resolve(many(3)) }),
      { cursor: "nonsense" },
    );

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("declares no change of its own: publishing belongs to the write", () => {
    expect(listWorkspaces.changes).toBeUndefined();
  });
});

function many(count: number): WorkspaceSummaryRecord[] {
  return Array.from({ length: count }, (_, index) =>
    summary({
      id: `ws-${index}`,
      name: `Workspace ${index}`,
      lastActivityAt: new Date(Date.UTC(2026, 10, 1 + index)).toISOString(),
    }),
  );
}
