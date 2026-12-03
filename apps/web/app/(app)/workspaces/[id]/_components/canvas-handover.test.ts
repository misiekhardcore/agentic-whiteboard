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

const output = {
  mode: "client",
  appliedOnBoard: false,
  actionId: "call-1",
  ackRevision: 2,
  records,
};

describe("canvasHandoverOf", () => {
  it("publishes the records of a dynamic canvas tool part", () => {
    const handover = canvasHandoverOf(
      part({
        type: "dynamic-tool",
        toolName: "canvas.create",
        toolCallId: "call-1",
        state: "output-available",
        output,
      }),
    );

    // The name the capability registry uses has a dot, so the panel must match
    // the tool name rather than a `tool-canvas-` prefix.
    expect(handover).toEqual({ id: "call-1", records, revision: 2 });
  });

  it("publishes the records of a static canvas tool part", () => {
    const handover = canvasHandoverOf(
      part({
        type: "tool-canvas.create",
        toolCallId: "call-1",
        state: "output-available",
        output,
      }),
    );

    expect(handover).toEqual({ id: "call-1", records, revision: 2 });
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
            toolCallId: "call-1",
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
            toolCallId: "call-2",
            state: "output-available",
            output: {
              ...output,
              actionId: "call-2",
              records: { ...records, remove: ["shape:old"] },
            },
          }),
        ],
      },
    ] as UIMessage[];

    expect(canvasHandoversOf(messages).map((handover) => handover.id)).toEqual([
      "call-1",
      "call-2",
    ]);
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
