import type { Actor, AuditChange } from "@v2/contracts";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { unusedBilling, unusedOrganizations, unusedThreads, unusedWorkspaces } from "./testing";

import {
  defineCanvasCapability,
  defineCapability,
  defineDocCapability,
  invoke,
  success,
} from "./index";
import type { AuditRecorderPort, CapabilityContext } from "./index";

const person: Actor = { type: "user", userId: "user-1", accountId: "account-1" };

function recorder(): AuditRecorderPort & { rows: AuditChange[] } {
  const rows: AuditChange[] = [];

  return {
    rows,
    record: (change) => {
      rows.push(change);
      return Promise.resolve();
    },
  };
}

function context(
  actor: Actor = person,
  extra: Partial<CapabilityContext> = {},
): { context: CapabilityContext; rows: AuditChange[] } {
  const audit = recorder();

  return {
    rows: audit.rows,
    context: {
      actor,
      workspaces: { ...unusedWorkspaces },
      rooms: {
        snapshot: () => Promise.reject(new Error("not used")),
        apply: () => Promise.reject(new Error("not used")),
        save: () => Promise.reject(new Error("not used")),
        revoke: () => Promise.resolve(),
      },
      organizations: unusedOrganizations,
      billing: unusedBilling,
      threads: unusedThreads,
      audit,
      ...extra,
    },
  };
}

const readLength = defineCapability({
  name: "test.read-length",
  description: "Reads the length of a string it was authorized for.",
  input: z.object({ value: z.string() }),
  authorize: (_ctx, input) => ({ value: input.value }),
  run: (_ctx, _input, resource) => success({ length: resource.value.length }),
});

describe("invoke records one audit row per call", () => {
  it("records a successful read with its actor, outcome and duration", async () => {
    const { context: ctx, rows } = context();

    await invoke(readLength, ctx, { value: "hello" });

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      surface: "WORKSPACE",
      kind: "test.read-length",
      accountId: "account-1",
      actorType: "PERSON",
      actorUserId: "user-1",
      requestedByUserId: null,
      approvedByUserId: null,
      outcome: "SUCCEEDED",
      runId: null,
      input: { value: "hello" },
    });
    expect(rows[0]?.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("records a refusal and an invalid input, never nothing", async () => {
    const { context: ctx, rows } = context();
    const refusing = defineCapability({
      name: "test.refuse",
      description: "Always refuses.",
      input: z.object({}),
      run: () => ({ ok: false, code: "forbidden", error: "Not now." }) as const,
    });

    await invoke(refusing, ctx, {});
    await invoke(readLength, ctx, { value: 42 });

    expect(rows.map((row) => row.outcome)).toEqual(["REFUSED", "INVALID_INPUT"]);
    expect(rows[1]?.input).toEqual({ value: 42 });
  });

  it("records an authorization miss as not found", async () => {
    const { context: ctx, rows } = context();
    const missing = defineCapability({
      name: "test.missing",
      description: "Never finds its row.",
      input: z.object({}),
      authorize: () => null,
      run: () => success({}),
    });

    await invoke(missing, ctx, {});

    expect(rows[0]?.outcome).toBe("NOT_FOUND");
  });

  it("names the run, the asking person and the approving person for an agent", async () => {
    const agent: Actor = {
      type: "agent",
      runId: "run-1",
      accountId: "account-1",
      requestedByUserId: "user-1",
    };
    const { context: ctx, rows } = context(agent, { approvedByUserId: "user-2" });

    await invoke(readLength, ctx, { value: "hello" });

    expect(rows[0]).toMatchObject({
      actorType: "AGENT",
      actorUserId: null,
      requestedByUserId: "user-1",
      approvedByUserId: "user-2",
      runId: "run-1",
    });
  });

  it("records a handler that throws as failed and rethrows it", async () => {
    const { context: ctx, rows } = context();
    const broken = defineCapability({
      name: "test.broken",
      description: "Throws.",
      input: z.object({}),
      run: () => {
        throw new Error("boom");
      },
    });

    await expect(invoke(broken, ctx, {})).rejects.toThrow("boom");
    expect(rows[0]?.outcome).toBe("FAILED");
  });

  it("names the surface a document or canvas capability belongs to", async () => {
    const { context: ctx, rows } = context();
    const readsDoc = defineDocCapability({
      name: "test.read-doc",
      description: "Reads a document.",
      input: z.object({}),
      run: () => success({}),
    });
    const readsCanvas = defineCanvasCapability({
      name: "test.read-canvas",
      description: "Reads a canvas.",
      input: z.object({}),
      run: () => success({}),
    });

    await invoke(readsDoc, ctx, {});
    await invoke(readsCanvas, ctx, {});

    expect(rows.map((row) => row.surface)).toEqual(["DOC", "CANVAS"]);
  });

  it("suppresses the row when the owner records the change, but not its refusal", async () => {
    const { context: ctx, rows } = context();
    const ownChange = defineCapability({
      name: "test.own-change",
      description: "The store writes the row.",
      input: z.object({ workspaceId: z.string() }),
      surface: "DOC",
      ownerRecordsChange: true,
      run: () => success({}),
    });

    await invoke(ownChange, ctx, { workspaceId: "ws-1" });
    expect(rows).toEqual([]);

    await invoke(ownChange, ctx, {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ surface: "DOC", outcome: "INVALID_INPUT" });
  });
});
