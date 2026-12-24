import { describe, expect, it } from "vitest";

import { canvasHandoversOf, canvasHandoverOf } from "./canvas-handover";

const records = {
  shapes: [{ id: "shape:card-1", typeName: "shape", type: "geo" }],
  bindings: [],
  remove: [],
};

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
    const handover = canvasHandoverOf({
      type: "dynamic-tool",
      toolName: "canvas_create",
      toolCallId: "call_abc",
      state: "output-available",
      output,
    });

    expect(handover).toEqual({ id: ACTION_ID, records, revision: 2 });
  });

  it("publishes the records of a static canvas tool part", () => {
    const handover = canvasHandoverOf({
      type: "tool-canvas_create",
      toolCallId: "call_abc",
      state: "output-available",
      output,
    });

    expect(handover).toEqual({ id: ACTION_ID, records, revision: 2 });
  });

  it("ignores a document tool and a server-applied action", () => {
    expect(
      canvasHandoverOf({
        type: "dynamic-tool",
        toolName: "doc_read",
        toolCallId: "call-1",
        state: "output-available",
        output,
      }),
    ).toBeNull();

    expect(
      canvasHandoverOf({
        type: "dynamic-tool",
        toolName: "canvas_update",
        toolCallId: "call-1",
        state: "output-available",
        output: { ...output, mode: "server" },
      }),
    ).toBeNull();
  });

  it("collects the handovers of a whole conversation in order", () => {
    const messages = [
      {
        id: "m-1",
        role: "assistant",
        parts: [
          {
            type: "dynamic-tool",
            toolName: "canvas_create",
            toolCallId: "call_abc",
            state: "output-available",
            output,
          },
        ],
      },
      {
        id: "m-2",
        role: "assistant",
        parts: [
          {
            type: "tool-canvas_update",
            toolCallId: "call_def",
            state: "output-available",
            output: {
              ...output,
              actionId: "run-7-call_def",
              records: { ...records, remove: ["shape:old"] },
            },
          },
        ],
      },
    ];

    expect(canvasHandoversOf(messages).map((handover) => handover.id)).toEqual([
      ACTION_ID,
      "run-7-call_def",
    ]);
  });

  it("ignores a client result the room could not match to an action", () => {
    expect(
      canvasHandoverOf({
        type: "dynamic-tool",
        toolName: "canvas_create",
        toolCallId: "call_abc",
        state: "output-available",
        output: { ...output, actionId: undefined },
      }),
    ).toBeNull();
  });

  it("waits for the output and ignores a result without records", () => {
    expect(
      canvasHandoverOf({
        type: "dynamic-tool",
        toolName: "canvas_create",
        toolCallId: "call-1",
        state: "input-available",
        input: {},
      }),
    ).toBeNull();

    expect(
      canvasHandoverOf({
        type: "dynamic-tool",
        toolName: "canvas_create",
        toolCallId: "call-1",
        state: "output-available",
        output: { mode: "client", actionId: "call-1" },
      }),
    ).toBeNull();
  });
});
