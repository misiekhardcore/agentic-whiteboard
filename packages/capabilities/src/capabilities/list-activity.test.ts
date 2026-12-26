import type { Actor } from "@v2/contracts";
import { describe, expect, it, vi } from "vitest";

import { absentPorts } from "../absent-ports";
import type { ActivityEntryRecord, CapabilityContext } from "../context";
import { invoke } from "../invoke";

import {
  DEFAULT_ACTIVITY_PAGE,
  listActivity,
  MAX_ACTIVITY_PAGE,
} from "./list-activity";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  userId: "user-1",
};

function entry(overrides: Partial<ActivityEntryRecord> = {}): ActivityEntryRecord {
  return {
    id: "act-1",
    sequence: 1,
    surface: "DOC",
    kind: "doc_write",
    organizationId: "org-1",
    workspaceId: "ws-1",
    workspaceName: "Workspace",
    targetSurfaceId: "doc-1",
    actorType: "PERSON",
    actorUserId: "user-1",
    actorName: "Ada",
    approvedByUserId: null,
    approverName: null,
    outcome: "SUCCEEDED",
    durationMs: 12,
    runId: null,
    proposalId: null,
    summary: { title: "Edited" },
    details: null,
    reverts: null,
    createdAt: "2026-11-20T09:00:00.000Z",
    ...overrides,
  };
}

function readerResult(rows: ActivityEntryRecord[] = [entry()]) {
  return {
    entries: rows,
    rows,
    activity: rows,
    nextCursor: null,
    total: rows.length,
  };
}

function allowMembership() {
  return { membership: () => Promise.resolve({ role: "owner" }) };
}

function context(
  actor: Actor,
  reader: { list: (input: unknown) => Promise<unknown> } | undefined,
  organizations?: CapabilityContext["organizations"],
): CapabilityContext {
  return {
    actor,
    organizations: organizations === undefined ? allowMembership() : organizations,
    activity: reader as never,
  };
}

describe("activity_list", () => {
  it("is a read with no changes", () => {
    expect(listActivity.changes).toBeUndefined();
  });

  it("reads the actor's organization with the default page size", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    const result = await invoke(listActivity, context(person, { list }), {});

    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("expected activity");
    expect(list).toHaveBeenCalledWith({
      organizationId: "org-1",
      surface: undefined,
      surfaces: undefined,
      actor: undefined,
      actorUserId: undefined,
      requestedBy: undefined,
      agentOnly: undefined,
      outcome: undefined,
      limit: DEFAULT_ACTIVITY_PAGE,
      cursor: undefined,
    });
    expect(result.entries).toHaveLength(1);
    expect(result.rows).toHaveLength(1);
    expect(result.activity).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(result.nextCursor).toBeNull();
  });

  it("is available to an agent scoped to its organization", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    const result = await invoke(listActivity, context(agent, { list }), {});

    expect(result.ok).toBe(true);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ organizationId: "org-1" }));
  });

  it("refuses a non-member via the organization gateway", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    const result = await invoke(
      listActivity,
      context(person, { list }, { membership: () => Promise.resolve(null) }),
      {},
    );

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(list).not.toHaveBeenCalled();
  });

  it("filters by a single surface", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    await invoke(listActivity, context(person, { list }), { surface: "DOC" });

    expect(list).toHaveBeenCalledWith(expect.objectContaining({ surface: "DOC", surfaces: ["DOC"] }));
  });

  it("filters by an array of surfaces", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    await invoke(listActivity, context(person, { list }), { surface: ["DOC", "CANVAS"] });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ surface: "DOC", surfaces: ["DOC", "CANVAS"] }),
    );
  });

  it("filters by surfaces directly", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    await invoke(listActivity, context(person, { list }), { surfaces: ["WORKSPACE"] });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ surface: "WORKSPACE", surfaces: ["WORKSPACE"] }),
    );
  });

  it("passes actor, requestedBy, agentOnly and outcome filters", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    await invoke(listActivity, context(person, { list }), {
      actor: "Ada",
      requestedBy: "Ada",
      agentOnly: true,
      outcome: "REFUSED",
    });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({
        actor: "Ada",
        requestedBy: "Ada",
        agentOnly: true,
        outcome: "REFUSED",
      }),
    );
  });

  it("passes actorUserId and converts null to undefined", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    await invoke(listActivity, context(person, { list }), { actorUserId: "user-2" });
    await invoke(listActivity, context(person, { list }), { actorUserId: null });

    expect(list).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ actorUserId: "user-2" }),
    );
    expect(list).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ actorUserId: undefined }),
    );
  });

  it("honours a page size and cursor", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    await invoke(listActivity, context(person, { list }), { limit: 5, cursor: "abc" });

    expect(list).toHaveBeenCalledWith(expect.objectContaining({ limit: 5, cursor: "abc" }));
  });

  it("caps and validates the page size", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    const tooBig = await invoke(listActivity, context(person, { list }), { limit: 51 });
    const tooSmall = await invoke(listActivity, context(person, { list }), { limit: 0 });

    expect(tooBig).toMatchObject({ ok: false, code: "invalid-input" });
    expect(tooSmall).toMatchObject({ ok: false, code: "invalid-input" });
    expect(list).not.toHaveBeenCalled();
  });

  it("refuses an invalid surface, outcome or cursor", async () => {
    const list = vi.fn(() => Promise.resolve(readerResult()));
    const badSurface = await invoke(listActivity, context(person, { list }), { surface: "NOPE" });
    const badOutcome = await invoke(listActivity, context(person, { list }), { outcome: "NOPE" });
    const badCursor = await invoke(listActivity, context(person, { list }), { cursor: "" });

    expect(badSurface).toMatchObject({ ok: false, code: "invalid-input" });
    expect(badOutcome).toMatchObject({ ok: false, code: "invalid-input" });
    expect(badCursor).toMatchObject({ ok: false, code: "invalid-input" });
    expect(list).not.toHaveBeenCalled();
  });

  it("returns the page size cap constant", () => {
    expect(MAX_ACTIVITY_PAGE).toBe(50);
  });
});
