import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { CapabilityContext, WorkspaceReader } from "../context";
import { createWorkspace, invoke, WORKSPACE_DESCRIPTION_MAX } from "../index";
import {
  auditMatching,
  unusedBilling,
  unusedOrganizations,
  unusedThreads,
  unusedWorkspaces,
} from "../testing";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

const created = {
  id: "ws-new",
  name: "Untitled workspace",
  status: "PLANNING" as const,
};

function context(actor: Actor, workspaces: Partial<WorkspaceReader> = {}): CapabilityContext {
  return {
    actor,
    workspaces: {
      ...unusedWorkspaces,
      create: () => Promise.resolve(created),
      ...workspaces,
    },
    rooms: createInMemoryRoomOwner(),
    organizations: unusedOrganizations,
    billing: unusedBilling,
    threads: unusedThreads,
  };
}

describe("workspace.create", () => {
  it("creates a blank workspace in the actor's account, naming the person who asked", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    const result = await invoke(createWorkspace, context(person, { create }), {});

    expect(create).toHaveBeenCalledWith({
      accountId: "account-1",
      name: "Untitled workspace",
      description: null,
      createdBy: "user-1",
      audit: auditMatching({
        actorType: "PERSON",
        actorUserId: "user-1",
        requestedByUserId: null,
        startedAt: expect.any(Number),
      }),
    });
    expect(result).toEqual({
      ok: true,
      workspace: { id: created.id, name: created.name, status: created.status },
    });
  });

  it("keeps the name the person gave, trimmed", async () => {
    const create = vi.fn(() => Promise.resolve({ ...created, name: "Activation" }));

    const result = await invoke(createWorkspace, context(person, { create }), {
      name: "  Activation  ",
    });

    expect(create).toHaveBeenCalledWith({
      accountId: "account-1",
      name: "Activation",
      description: null,
      createdBy: "user-1",
      audit: auditMatching({ actorUserId: "user-1" }),
    });
    expect(result).toMatchObject({ ok: true, workspace: { name: "Activation" } });
  });

  it("falls back to the blank name when the name is only whitespace", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    await invoke(createWorkspace, context(person, { create }), { name: "   " });

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: "Untitled workspace" }));
  });

  it("refuses a name longer than the limit before writing anything", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    const result = await invoke(createWorkspace, context(person, { create }), {
      name: "a".repeat(121),
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(create).not.toHaveBeenCalled();
  });

  it("creates for the agent too, naming the person who asked", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    const result = await invoke(createWorkspace, context(agent, { create }), {
      name: "Billing revamp",
    });

    expect(create).toHaveBeenCalledWith({
      accountId: "account-1",
      name: "Billing revamp",
      description: null,
      createdBy: "user-1",
      audit: auditMatching({
        actorType: "AGENT",
        actorUserId: null,
        requestedByUserId: "user-1",
        runId: "run-1",
      }),
    });
    expect(result).toMatchObject({ ok: true, workspace: { id: "ws-new" } });
  });

  it("keeps the description the person wrote, trimmed", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    await invoke(createWorkspace, context(person, { create }), {
      name: "Activation",
      description: "  The onboarding flow.  ",
    });

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ description: "The onboarding flow." }),
    );
  });

  it("treats a blank description as no description", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    await invoke(createWorkspace, context(person, { create }), {
      name: "Activation",
      description: "   ",
    });

    expect(create).toHaveBeenCalledWith(expect.objectContaining({ description: null }));
  });

  it("refuses a description longer than the limit before writing anything", async () => {
    const create = vi.fn(() => Promise.resolve(created));

    const result = await invoke(createWorkspace, context(person, { create }), {
      name: "Activation",
      description: "a".repeat(WORKSPACE_DESCRIPTION_MAX + 1),
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(create).not.toHaveBeenCalled();
  });

  it("declares the dataset a caller must re-read after the write", () => {
    expect(createWorkspace.changes?.({ workspace: created })).toEqual([
      { key: "workspaces", scope: "account" },
    ]);
  });
});
