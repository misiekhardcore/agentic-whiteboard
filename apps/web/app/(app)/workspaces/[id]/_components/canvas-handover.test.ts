import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";

import { canvasHandoversOf, canvasHandoverOf } from "./canvas-handover";

type Part = UIMessage["parts"][number];

function part(value: Record<string, unknown>): Part {
  return value as unknown as Part;
}

const records = {
  shapes: [{ id: "shape:card-1", type: "geo" }],
  bindings: [],
  remove: [],
};

// The tool call id and the action id are different things: the room records
// the action under the run-scoped replay key, and only that key can be acked.
const ACTION_ID = "run-7-call_abc";

const output = {
  mode: "client",
  appliedOnBoard: false,
  actionId: ACTION_ID,
  ackRevision: 2,
  records,
};

describe("canvasHandoverOf", () => {
  it("publishes the records of a dynamic canvas tool part", () => {
    const handover = canvasHandoverOf(
      part({
        type: "dynamic-tool",
        toolName: "canvas.create",
        toolCallId: "call_abc",
        state: "output-available",
        output,
      }),
    );

    // The name the capability registry uses has a dot, so the panel must match
    // the tool name rather than a `tool-canvas-` prefix, and the ack must name
    // the id the room stored the action under, not the provider's call id.
    expect(handover).toEqual({ id: ACTION_ID, records, revision: 2 });
  });

  it("publishes the records of a static canvas tool part", () => {
    const handover = canvasHandoverOf(
      part({
        type: "tool-canvas.create",
        toolCallId: "call_abc",
        state: "output-available",
        output,
      }),
    );

    expect(handover).toEqual({ id: ACTION_ID, records, revision: 2 });
  });

  it("ignores a document tool and a server-applied action", () => {
    expect(
      canvasHandoverOf(
        part({
          type: "dynamic-tool",
          toolName: "doc.read",
          toolCallId: "call-1",
          state: "output-available",
          output,
        }),
      ),
    ).toBeNull();

    expect(
      canvasHandoverOf(
        part({
          type: "dynamic-tool",
          toolName: "canvas.update",
          toolCallId: "call-1",
          state: "output-available",
          output: { ...output, mode: "server" },
        }),
      ),
    ).toBeNull();
  });

  it("collects the handovers of a whole conversation in order", () => {
    const messages = [
      {
        id: "m-1",
        role: "assistant",
        parts: [
          part({
            type: "dynamic-tool",
            toolName: "canvas.create",
            toolCallId: "call_abc",
            state: "output-available",
            output,
          }),
        ],
      },
      {
        id: "m-2",
        role: "assistant",
        parts: [
          part({
            type: "tool-canvas.update",
            toolCallId: "call_def",
            state: "output-available",
            output: {
              ...output,
              actionId: "run-7-call_def",
              records: { ...records, remove: ["shape:old"] },
            },
          }),
        ],
      },
    ] as UIMessage[];

    expect(canvasHandoversOf(messages).map((handover) => handover.id)).toEqual([
      ACTION_ID,
      "run-7-call_def",
    ]);
  });

  it("ignores a client result the room could not match to an action", () => {
    // Without the room's action id the ack has nothing to name, and the room
    // refuses it; publishing would only produce a 409.
    expect(
      canvasHandoverOf(
        part({
          type: "dynamic-tool",
          toolName: "canvas.create",
          toolCallId: "call_abc",
          state: "output-available",
          output: { ...output, actionId: undefined },
        }),
      ),
    ).toBeNull();
  });

  it("waits for the output and ignores a result without records", () => {
    expect(
      canvasHandoverOf(
        part({
          type: "dynamic-tool",
          toolName: "canvas.create",
          toolCallId: "call-1",
          state: "input-available",
          input: {},
        }),
      ),
    ).toBeNull();

    expect(
      canvasHandoverOf(
        part({
          type: "dynamic-tool",
          toolName: "canvas.create",
          toolCallId: "call-1",
          state: "output-available",
          output: { mode: "client", actionId: "call-1" },
        }),
      ),
    ).toBeNull();
  });
});
