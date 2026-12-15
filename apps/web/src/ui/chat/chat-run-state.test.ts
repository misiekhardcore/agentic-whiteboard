import { describe, expect, it } from "vitest";

import {
  chatRunReducer,
  idleTurnWatch,
  initialChatRunState,
  turnAwaiting,
  watchTurn,
} from "./chat-run-state";

const running = { runId: "run-1", status: "running" as const, abortReason: null };

describe("the chat run state", () => {
  it("keeps the draft and the notice when another thread loads", () => {
    const drafted = chatRunReducer(initialChatRunState, {
      type: "drafted",
      text: "half a thought",
    });
    const noticed = chatRunReducer(drafted, {
      type: "notice",
      message: "Attachments are not supported yet.",
    });

    const shown = chatRunReducer(noticed, {
      type: "thread-shown",
      run: running,
      approvals: [],
    });

    expect(shown.draft).toBe("half a thought");
    expect(shown.composerNotice).toBe("Attachments are not supported yet.");
    expect(shown.run).toEqual(running);
  });

  it("clears the transcript and the run but keeps the draft when the chat is cleared", () => {
    const shown = chatRunReducer(initialChatRunState, {
      type: "thread-shown",
      run: running,
      approvals: [],
    });
    const drafted = chatRunReducer(shown, { type: "drafted", text: "keep me" });

    const cleared = chatRunReducer(drafted, { type: "thread-cleared" });

    expect(cleared.run).toEqual({ runId: null, status: "idle", abortReason: null });
    expect(cleared.approvals).toEqual([]);
    expect(cleared.draft).toBe("keep me");
  });

  it("waits for a sent turn to stream before it reconciles the thread", () => {
    const idling = watchTurn(turnAwaiting(), "ready");

    expect(idling.settled).toBe(false);
    expect(idling.watch.awaiting).toBe(true);

    const submitted = watchTurn(idling.watch, "submitted");
    expect(submitted.settled).toBe(false);

    const streaming = watchTurn(submitted.watch, "streaming");
    expect(streaming.settled).toBe(false);

    const finished = watchTurn(streaming.watch, "ready");
    expect(finished.settled).toBe(true);
    expect(finished.watch.awaiting).toBe(false);
  });

  it("settles a turn that fails before it streams and ignores idle renders", () => {
    expect(watchTurn(turnAwaiting(), "error").settled).toBe(true);
    expect(watchTurn(idleTurnWatch, "ready").settled).toBe(false);
  });

  it("names the approval it is deciding, and the error that ends the wait", () => {
    const deciding = chatRunReducer(initialChatRunState, {
      type: "deciding",
      toolCallId: "call-1",
    });
    expect(deciding.deciding).toBe("call-1");

    const failed = chatRunReducer(deciding, {
      type: "decision-failed",
      message: "That approval is no longer open.",
    });
    const settled = chatRunReducer(failed, { type: "deciding", toolCallId: null });
    expect(settled.decisionError).toBe("That approval is no longer open.");

    const retried = chatRunReducer(failed, { type: "deciding", toolCallId: "call-1" });
    expect(retried.decisionError).toBeNull();

    expect(settled.deciding).toBeNull();
  });
});
