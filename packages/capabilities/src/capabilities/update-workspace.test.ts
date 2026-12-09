import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import type { CapabilityContext, WorkspaceReader } from "../context";
import { invoke, updateWorkspace } from "../index";
import { unusedBilling, unusedOrganizations, unusedWorkspaces, unusedThreads } from "../testing";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };
const outsider: Actor = { type: "user", userId: "user-2", accountId: "account-2" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

const auditMatching = (subject: Record<string, unknown>): unknown =>
  expect.objectContaining(subject);

const workspace = {
  id: "ws-1",
  name: "Launch plan",
  accountId: "account-1",
  docRoomId: "doc-1",
  archived: false,
};

type WorkspaceUpdate = Parameters<WorkspaceReader["update"]>[0];

type UpdatedWorkspace = Awaited<ReturnType<WorkspaceReader["update"]>>;

function merged(input: WorkspaceUpdate): UpdatedWorkspace {
  return {
    id: workspace.id,
    name: input.name ?? workspace.name,
    description: input.description === undefined ? null : input.description,
    status: input.status ?? "PLANNING",
  };
}

function context(
  actor: Actor,
  update: (input: WorkspaceUpdate) => Promise<UpdatedWorkspace> = (input) =>
    Promise.resolve(merged(input)),
): { context: CapabilityContext; updates: WorkspaceUpdate[] } {
  const updates: WorkspaceUpdate[] = [];

  return {
    updates,
    context: {
      actor,
      workspaces: {
        ...unusedWorkspaces,
        findById: (id) => Promise.resolve(id === workspace.id ? workspace : null),
        update: (input) => {
          updates.push(input);
          return update(input);
        },
      },
      rooms: createInMemoryRoomOwner(),
      organizations: unusedOrganizations,
      billing: unusedBilling,
      threads: unusedThreads,
    },
  };
}

describe("workspace.update", () => {
  it("renames the workspace for the asking person and answers the merged row", async () => {
    const { context: capabilityContext, updates } = context(person);

    const result = await invoke(updateWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      name: "  Launch plan v2  ",
    });

    expect(updates).toEqual([
      {
        id: "ws-1",
        name: "Launch plan v2",
        actorUserId: "user-1",
        audit: auditMatching({ actorType: "PERSON", actorUserId: "user-1" }),
      },
    ]);
    expect(result).toEqual({
      ok: true,
      workspaceId: "ws-1",
      name: "Launch plan v2",
      description: null,
      status: "PLANNING",
    });
  });

  it("moves the stage and writes the description in the same call", async () => {
    const { context: capabilityContext, updates } = context(person);

    const result = await invoke(updateWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      status: "IN_PROGRESS",
      description: "  Ship the onboarding flow.  ",
    });

    expect(updates).toEqual([
      {
        id: "ws-1",
        status: "IN_PROGRESS",
        description: "Ship the onboarding flow.",
        actorUserId: "user-1",
        audit: auditMatching({ actorUserId: "user-1" }),
      },
    ]);
    expect(result).toMatchObject({
      ok: true,
      description: "Ship the onboarding flow.",
      status: "IN_PROGRESS",
    });
  });

  it("records the asking person, not the agent's run, as the actor", async () => {
    const { context: capabilityContext, updates } = context(agent);

    await invoke(updateWorkspace, capabilityContext, { workspaceId: "ws-1", name: "Renamed" });

    expect(updates[0]?.actorUserId).toBe("user-1");
    expect(updates[0]?.audit).toMatchObject({
      actorType: "AGENT",
      requestedByUserId: "user-1",
      runId: "run-1",
    });
  });

  it("refuses a workspace in another account without writing anything", async () => {
    const { context: capabilityContext, updates } = context(outsider);

    const result = await invoke(updateWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      name: "Renamed",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(updates).toEqual([]);
  });

  it("refuses an empty name before writing anything", async () => {
    const { context: capabilityContext, updates } = context(person);

    const result = await invoke(updateWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      name: "   ",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(updates).toEqual([]);
  });

  it("refuses a call that names nothing to change", async () => {
    const { context: capabilityContext, updates } = context(person);

    const result = await invoke(updateWorkspace, capabilityContext, { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(updates).toEqual([]);
  });

  it("refuses a status outside the workspace vocabulary", async () => {
    const { context: capabilityContext, updates } = context(person);

    const result = await invoke(updateWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      status: "SHIPPED",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(updates).toEqual([]);
  });

  it("declares no approval: a rename is an ordinary write the agent may make", () => {
    expect(updateWorkspace.approval).toBeUndefined();
  });

  it("declares both datasets a caller must re-read after the write", () => {
    expect(
      updateWorkspace.changes?.({
        workspaceId: "ws-1",
        name: "Launch plan",
        description: null,
        status: "PLANNING",
      }),
    ).toEqual([
      { key: "workspaces", scope: "account" },
      { key: "workspace:ws-1", scope: "account" },
    ]);
  });
});
