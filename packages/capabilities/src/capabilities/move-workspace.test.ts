import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { absentPorts } from "../absent-ports";
import type { CapabilityContext, MoveWorkspaceRecord, WorkspaceRecord } from "../index";
import { invoke, moveWorkspace } from "../index";
import { auditMatching } from "../testing";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const outsider: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-2",
  organizationId: "org-2",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  userId: "user-1",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Launch plan",
  organizationId: "org-1",
  docRoomId: "doc-1",
  canvasRoomId: "canvas-1",
  archived: false,
  permission: "edit",
};

function context(
  actor: Actor = person,
  record: WorkspaceRecord = workspace,
): { context: CapabilityContext; moves: MoveWorkspaceRecord[] } {
  const moves: MoveWorkspaceRecord[] = [];

  return {
    moves,
    context: {
      actor,
      workspaces: {
        ...absentPorts.workspaces,
        findById: (id) => Promise.resolve(id === record.id ? record : null),
        move: (input) => {
          moves.push(input);
          return Promise.resolve({ id: input.id, status: input.status, position: 5 });
        },
      },
    },
  };
}

describe("workspace_move", () => {
  it("asks the model for the workspace, the stage and the neighbours", () => {
    expect(Object.keys(moveWorkspace.modelSchema.shape)).toEqual([
      "workspaceId",
      "status",
      "previousId",
      "nextId",
    ]);
    expect(moveWorkspace.approval).toBeUndefined();
  });

  it("moves the card between the neighbours under the asking person", async () => {
    const { context: capabilityContext, moves } = context();

    const result = await invoke(moveWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      status: "IN_REVIEW",
      previousId: "ws-first",
      nextId: "ws-last",
    });

    expect(result).toEqual({
      ok: true,
      workspaceId: "ws-1",
      status: "IN_REVIEW",
      position: 5,
    });
    expect(moves).toEqual([
      {
        id: "ws-1",
        organizationId: "org-1",
        status: "IN_REVIEW",
        previousId: "ws-first",
        nextId: "ws-last",
        actorUserId: "user-1",
        audit: auditMatching({ actorType: "PERSON", actorUserId: "user-1" }),
      },
    ]);
  });

  it("reorders inside one column by naming no neighbours", async () => {
    const { context: capabilityContext, moves } = context();

    await invoke(moveWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      status: "PLANNING",
    });

    expect(moves[0]).toMatchObject({
      status: "PLANNING",
      previousId: null,
      nextId: null,
    });
  });

  it("moves the agent's card, recording the person who asked", async () => {
    const { context: capabilityContext, moves } = context(agent);

    await invoke(moveWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      status: "DONE",
    });

    expect(moves[0]).toMatchObject({
      actorUserId: "user-1",
      audit: auditMatching({ actorType: "AGENT", actorUserId: "user-1", runId: "run-1" }),
    });
  });

  it("refuses a card in another organization without confirming it exists", async () => {
    const { context: capabilityContext, moves } = context(outsider);

    const result = await invoke(moveWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      status: "DONE",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(moves).toEqual([]);
  });

  it("refuses to move a card of an archived workspace", async () => {
    const { context: capabilityContext, moves } = context(person, {
      ...workspace,
      archived: true,
    });

    const result = await invoke(moveWorkspace, capabilityContext, {
      workspaceId: "ws-1",
      status: "DONE",
    });

    expect(result).toMatchObject({ ok: false, code: "read-only" });
    expect(moves).toEqual([]);
  });

  it("declares the board and the workspace as the datasets to re-read", () => {
    expect(moveWorkspace.changes?.({ workspaceId: "ws-1", status: "DONE", position: 5 })).toEqual([
      { key: "workspaces", scope: "organization" },
      { key: "workspace:ws-1", scope: "organization" },
    ]);
  });
});
