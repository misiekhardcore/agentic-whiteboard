import { RoomOwnerError } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { invoke } from "../invoke";
import { contextFor } from "../test-support/canvas-context";
import { actionOf, createCanvasPort } from "../test-support/canvas-port";

import { canvasCreate } from "./canvas-create";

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
        throw new RoomOwnerError("duplicate-id", "Shape shape:card-1 already exists");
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
      boards: 1,
    });

    const result = await invoke(canvasCreate, contextFor(canvas.port), input);

    // The tool result is the only channel that carries the records to the
    // panel, so the board cannot have acked when this returns.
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
