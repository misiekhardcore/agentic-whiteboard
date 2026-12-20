import { RoomOwnerError } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import type { AppCapability } from "../define";
import { invoke } from "../invoke";
import { actionOf, contextFor, createCanvasPort } from "../test-support/canvas";

import {
  canvasAlign,
  canvasCreate,
  canvasDelete,
  canvasDistribute,
  canvasLabel,
  canvasMove,
  canvasPlace,
  canvasStack,
  canvasUpdate,
  focusedShapeSchema,
} from "./canvas-write";

const input = {
  workspaceId: "ws-run",
  idempotencyKey: "call-1",
  shapes: [{ type: "note" as const, id: "card-1" }],
};

describe("applying a canvas verb", () => {
  it("reports the revision the server wrote", async () => {
    const canvas = createCanvasPort({
      apply: () => ({ revision: "rev-4", applied: 1, mode: "server" }),
    });

    const result = await invoke(canvasCreate, contextFor(canvas.port), input);

    expect(result).toMatchObject({ ok: true, revision: "rev-4", applied: 1, mode: "server" });
  });

  it("maps a duplicate shape id to an invalid input a caller can fix", async () => {
    const canvas = createCanvasPort({
      apply: () => {
        throw new RoomOwnerError("invalid-input", "Shape shape:card-1 already exists");
      },
    });

    const result = await invoke(canvasCreate, contextFor(canvas.port), input);

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(result.ok ? "" : result.error).toContain("already exists");
  });

  it("hands the records to the open board without claiming they landed", async () => {
    const canvas = createCanvasPort({
      apply: () => ({
        revision: "rev-1",
        applied: 0,
        mode: "client",
        expectedRevision: 1,
        action: actionOf("call-1"),
      }),
    });

    const result = await invoke(canvasCreate, contextFor(canvas.port), input);

    expect(result).toMatchObject({
      ok: true,
      mode: "client",
      applied: 0,
      appliedOnBoard: false,
      actionId: "call-1",
      ackRevision: 2,
      note: "Handed to the open board; it applies and acks the action.",
      records: { shapes: [expect.objectContaining({ id: "shape:card-1" })] },
    });
    expect(canvas.calls).toHaveLength(1);
  });
});

const verbs = [
  {
    name: "canvas.create",
    capability: canvasCreate,
    input: { shapes: [{ type: "note", id: "card-1", text: "Hi" }] },
    op: { kind: "create", payload: { shapes: [{ type: "note", id: "card-1", text: "Hi" }] } },
  },
  {
    name: "canvas.update",
    capability: canvasUpdate,
    input: { shapes: [{ id: "card-1", x: 40 }] },
    op: { kind: "update", payload: { shapes: [{ id: "card-1", x: 40 }] } },
  },
  {
    name: "canvas.delete",
    capability: canvasDelete,
    input: { ids: ["card-1"] },
    op: { kind: "delete", payload: { ids: ["card-1"] } },
  },
  {
    name: "canvas.label",
    capability: canvasLabel,
    input: { ids: ["card-1", "card-2"], text: "Ship it" },
    op: { kind: "label", payload: { ids: ["card-1", "card-2"], text: "Ship it" } },
  },
  {
    name: "canvas.move",
    capability: canvasMove,
    input: { ids: ["card-1"], dx: 20, dy: -10 },
    op: { kind: "move", payload: { ids: ["card-1"], dx: 20, dy: -10 } },
  },
  {
    name: "canvas.place",
    capability: canvasPlace,
    input: { ids: ["card-1"], x: 500, y: 300 },
    op: { kind: "place", payload: { ids: ["card-1"], x: 500, y: 300 } },
  },
  {
    name: "canvas.align",
    capability: canvasAlign,
    input: { ids: ["card-1", "card-2"], edge: "left" },
    op: { kind: "align", payload: { ids: ["card-1", "card-2"], edge: "left" } },
  },
  {
    name: "canvas.stack",
    capability: canvasStack,
    input: { ids: ["card-1", "card-2"], direction: "row", gap: 24 },
    op: { kind: "stack", payload: { ids: ["card-1", "card-2"], direction: "row", gap: 24 } },
  },
  {
    name: "canvas.distribute",
    capability: canvasDistribute,
    input: { ids: ["card-1", "card-2"], axis: "horizontal" },
    op: { kind: "distribute", payload: { ids: ["card-1", "card-2"], axis: "horizontal" } },
  },
] as const;

type InputOf<Capability> =
  Capability extends AppCapability<infer Input, Record<string, unknown>, unknown> ? Input : never;

type VerbRunField = "workspaceId" | "idempotencyKey";

type IsAny<Value> = 0 extends 1 & Value ? true : false;

type AllVerbInputs = InputOf<(typeof verbs)[number]["capability"]>;

type RunFieldGap = Exclude<VerbRunField, keyof AllVerbInputs>;

const everyVerbCarriesItsRunFields: [RunFieldGap] extends [never] ? [] : RunFieldGap = [];

const everyVerbInputResolves: IsAny<AllVerbInputs> extends true ? ["an unresolved input"] : [] = [];

describe("the run-supplied fields a verb's input carries", () => {
  it("keeps workspaceId and idempotencyKey in the type every verb runs on", () => {
    expect(everyVerbCarriesItsRunFields).toEqual([]);
    expect(everyVerbInputResolves).toEqual([]);
  });

  it.each(verbs)("$name refuses a call that has no workspaceId", async ({ capability, input }) => {
    const canvas = createCanvasPort();

    const result = await invoke(
      capability as AppCapability<unknown, Record<string, unknown>, unknown>,
      contextFor(canvas.port),
      { idempotencyKey: "op-1", ...input },
    );

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(canvas.calls).toHaveLength(0);
  });

  it.each(verbs)(
    "$name refuses a call that has no idempotencyKey",
    async ({ capability, input }) => {
      const canvas = createCanvasPort();

      const result = await invoke(
        capability as AppCapability<unknown, Record<string, unknown>, unknown>,
        contextFor(canvas.port),
        { workspaceId: "ws-run", ...input },
      );

      expect(result).toMatchObject({ ok: false, code: "invalid-input" });
      expect(canvas.calls).toHaveLength(0);
    },
  );
});

describe.each(verbs)("$name", ({ capability, input, op }) => {
  it("sends one verb payload to the canvas room", async () => {
    const canvas = createCanvasPort();

    const result = await invoke(
      capability as AppCapability<unknown, Record<string, unknown>, unknown>,
      contextFor(canvas.port),
      { workspaceId: "ws-run", idempotencyKey: "op-1", ...input },
    );

    expect(result.ok).toBe(true);
    expect(canvas.calls).toHaveLength(1);
    expect(canvas.calls[0]).toMatchObject({
      room: { kind: "canvas", id: "ws-run", organizationId: "org-1" },
      idempotencyKey: "op-1",
      mode: "auto",
      ops: [op],
    });
  });

  it("refuses an archived workspace before it reaches the room", async () => {
    const canvas = createCanvasPort();

    const result = await invoke(
      capability as AppCapability<unknown, Record<string, unknown>, unknown>,
      contextFor(canvas.port, { archived: true }),
      { workspaceId: "ws-run", idempotencyKey: "op-1", ...input },
    );

    expect(result).toMatchObject({ ok: false, code: "read-only" });
    expect(canvas.calls).toHaveLength(0);
  });
});

describe("the shape a model draws", () => {
  it("takes a palette colour and refuses a CSS one", () => {
    expect(focusedShapeSchema.safeParse({ type: "geo", color: "light-blue" }).success).toBe(true);

    expect(focusedShapeSchema.safeParse({ type: "geo", color: "#ADD8E6" }).success).toBe(false);
  });

  it("refuses a field it does not draw instead of dropping it", () => {
    expect(focusedShapeSchema.safeParse({ type: "geo", width: 200 }).success).toBe(false);
    expect(
      focusedShapeSchema.safeParse({ type: "geo", x: 80, y: 80, w: 200, h: 100, text: "Plan" })
        .success,
    ).toBe(true);
  });
});
