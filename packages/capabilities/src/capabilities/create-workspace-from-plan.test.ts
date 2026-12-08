import type { ApplyInput, ApplyResult, Actor, RoomOwnerPort } from "@v2/contracts";
import { RoomOwnerError } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { CapabilityContext, NewWorkspaceRecord, WorkspaceReader } from "../context";
import { createWorkspaceFromPlan, invoke } from "../index";
import { unusedBilling, unusedOrganizations, unusedWorkspaces } from "../testing";

const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

const created: NewWorkspaceRecord = {
  id: "ws-plan",
  name: "Billing revamp",
  status: "PLANNING",
  docRoomId: "doc-plan",
};

function context(
  workspaces: Partial<WorkspaceReader> = {},
  rooms: RoomOwnerPort = recordingRooms().rooms,
): CapabilityContext {
  return {
    actor: agent,
    workspaces: {
      ...unusedWorkspaces,
      create: () => Promise.resolve(created),
      ...workspaces,
    },
    rooms,
    organizations: unusedOrganizations,
    billing: unusedBilling,
  };
}

function recordingRooms(result?: ApplyResult | Error) {
  const applied: ApplyInput[] = [];

  const rooms: RoomOwnerPort = {
    snapshot: () => Promise.reject(new Error("snapshot was not expected")),
    apply: (input) => {
      applied.push(input);
      if (result instanceof Error) return Promise.reject(result);
      return Promise.resolve(result ?? { revision: "rev-1", applied: 1, mode: "server" });
    },
    save: () => Promise.reject(new Error("save was not expected")),
    revoke: () => Promise.reject(new Error("revoke was not expected")),
  };

  return { rooms, applied };
}

const plan = {
  name: "  Billing revamp  ",
  status: "IN_PROGRESS" as const,
  outline: [
    { kind: "heading" as const, level: 1, text: "Billing revamp" },
    { kind: "paragraph" as const, level: null, text: "Move invoices to a new page." },
  ],
  idempotencyKey: "run-1-call-1",
};

describe("workspace.createFromPlan", () => {
  it("creates the workspace in the stage it was given and appends the outline to its document", async () => {
    const create = vi.fn(() => Promise.resolve(created));
    const { rooms, applied } = recordingRooms();

    const result = await invoke(createWorkspaceFromPlan, context({ create }, rooms), plan);

    expect(create).toHaveBeenCalledWith({
      accountId: "account-1",
      name: "Billing revamp",
      createdBy: null,
      status: "IN_PROGRESS",
    });
    expect(applied.map((call) => call.room)).toEqual([
      { kind: "doc", id: "doc-plan", accountId: "account-1" },
      { kind: "doc", id: "doc-plan", accountId: "account-1" },
    ]);
    expect(applied.map((call) => call.idempotencyKey)).toEqual([
      "run-1-call-1-1",
      "run-1-call-1-2",
    ]);
    expect(applied[0]?.ops).toEqual([
      {
        kind: "append-block",
        payload: {
          block: {
            id: "block_run-1-call-1-1",
            kind: "heading",
            level: 1,
            text: "Billing revamp",
          },
        },
      },
    ]);
    expect(result).toEqual({
      ok: true,
      workspace: { id: "ws-plan", name: "Billing revamp", status: "PLANNING" },
      applied: 2,
    });
  });

  it("creates the workspace with the default stage when none is described", async () => {
    let asked: Parameters<WorkspaceReader["create"]>[0] | undefined;
    const create = vi.fn((input: Parameters<WorkspaceReader["create"]>[0]) => {
      asked = input;
      return Promise.resolve(created);
    });

    await invoke(createWorkspaceFromPlan, context({ create }), { ...plan, status: undefined });

    expect(asked).not.toHaveProperty("status");
  });

  it("refuses before writing anything when the plan has no blocks", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    const result = await invoke(createWorkspaceFromPlan, context({ create }), {
      ...plan,
      outline: [],
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(create).not.toHaveBeenCalled();
  });

  it("answers a document the room refuses as a value, naming the surface", async () => {
    const { rooms } = recordingRooms(new RoomOwnerError("read-only", "The room was revoked"));

    const result = await invoke(createWorkspaceFromPlan, context({}, rooms), plan);

    expect(result).toMatchObject({
      ok: false,
      code: "read-only",
      error: "This workspace is archived and the document refuses writes.",
    });
  });

  it("writes through the same room owner a person's document edit uses", async () => {
    const rooms = createInMemoryRoomOwner({
      rooms: [
        {
          room: { kind: "doc", id: "doc-plan", accountId: "account-1" },
          content: { blocks: [] },
        },
      ],
    });

    const result = await invoke(createWorkspaceFromPlan, context({}, rooms), {
      ...plan,
      outline: [{ kind: "paragraph", level: null, text: "One block." }],
    });

    const snapshot = await rooms.snapshot({
      kind: "doc",
      id: "doc-plan",
      accountId: "account-1",
    });

    const content = snapshot.content as { blocks: { text: string }[] };

    expect(result).toMatchObject({ ok: true, applied: 1 });
    expect(content.blocks.map((block) => block.text)).toEqual(["One block."]);
  });
});
