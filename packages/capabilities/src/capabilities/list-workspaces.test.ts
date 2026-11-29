import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { CapabilityContext, WorkspaceReader, WorkspaceSummaryRecord } from "../context";
import { invoke, listWorkspaces } from "../index";
import { unusedBilling, unusedOrganizations, unusedWorkspaces } from "../testing";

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
    surfaces: ["doc"],
    lastActivityAt: "2026-11-20T09:00:00.000Z",
    touchedBy: "Ada",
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
  };
}

describe("workspace.list", () => {
  it("reads the actor's account and puts the newest activity first", async () => {
    const listForAccount = vi.fn(() =>
      Promise.resolve([
        summary({ id: "old", lastActivityAt: "2026-11-01T09:00:00.000Z" }),
        summary({ id: "new", lastActivityAt: "2026-11-27T09:00:00.000Z" }),
        summary({ id: "middle", lastActivityAt: "2026-11-20T09:00:00.000Z" }),
      ]),
    );

    const result = await invoke(listWorkspaces, context(person, { listForAccount }), {});

    if (!result.ok) throw new Error("expected the index to be read");
    expect(listForAccount).toHaveBeenCalledWith("account-1", { includeArchived: false });
    expect(result.workspaces.map((workspace) => workspace.id)).toEqual(["new", "middle", "old"]);
  });

  it("carries the card's facts: stage, surfaces, preview and who touched it", async () => {
    const result = await invoke(
      listWorkspaces,
      context(person, { listForAccount: () => Promise.resolve([summary()]) }),
      {},
    );

    if (!result.ok) throw new Error("expected the index to be read");
    expect(result.workspaces[0]).toEqual({
      id: "ws-1",
      name: "Activation",
      description: "The onboarding flow.",
      status: "PLANNING",
      surfaces: ["doc"],
      lastActivityAt: "2026-11-20T09:00:00.000Z",
      touchedBy: "Ada",
    });
  });

  it("leaves archived workspaces out unless the caller asks for them", async () => {
    const listForAccount = vi.fn(() => Promise.resolve([]));

    await invoke(listWorkspaces, context(person, { listForAccount }), {});
    await invoke(listWorkspaces, context(person, { listForAccount }), { includeArchived: true });

    expect(listForAccount).toHaveBeenNthCalledWith(1, "account-1", { includeArchived: false });
    expect(listForAccount).toHaveBeenNthCalledWith(2, "account-1", { includeArchived: true });
  });

  it("is available to the agent, scoped to the account it acts for", async () => {
    const listForAccount = vi.fn(() => Promise.resolve([summary()]));

    const result = await invoke(listWorkspaces, context(agent, { listForAccount }), {});

    expect(result.ok).toBe(true);
    expect(listForAccount).toHaveBeenCalledWith("account-1", { includeArchived: false });
  });

  it("declares the dataset a caller must re-read after a change", () => {
    expect(listWorkspaces.changes?.({ workspaces: [] })).toEqual([
      { key: "workspaces", scope: "account" },
    ]);
  });
});
