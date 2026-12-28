import { afterEach, describe, expect, it, vi } from "vitest";

import { focusCommentThread, onCommentFocus, onCommentState, reportCommentState } from "./events";

const originalWindow = globalThis.window;

function withWindow(target: EventTarget): void {
  Object.defineProperty(globalThis, "window", { value: target, configurable: true });
}

afterEach(() => {
  Object.defineProperty(globalThis, "window", { value: originalWindow, configurable: true });
});

describe("comment events", () => {
  it("does nothing without a window", () => {
    expect(() => {
      focusCommentThread("thread-1");
      reportCommentState("thread-1", "outdated");
    }).not.toThrow();
  });

  it("delivers a focus request to listeners and stops after unsubscribe", () => {
    withWindow(new EventTarget());
    const handler = vi.fn();
    const stop = onCommentFocus(handler);

    focusCommentThread("thread-1");
    expect(handler).toHaveBeenCalledWith("thread-1");

    window.dispatchEvent(new CustomEvent("comments:focus", { detail: { threadId: 7 } }));
    expect(handler).toHaveBeenCalledTimes(1);

    stop();
    focusCommentThread("thread-2");
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("delivers valid anchor states and ignores invalid ones", () => {
    withWindow(new EventTarget());
    const handler = vi.fn();
    const stop = onCommentState(handler);

    reportCommentState("thread-1", "outdated");
    expect(handler).toHaveBeenCalledWith("thread-1", "outdated");

    window.dispatchEvent(
      new CustomEvent("comments:state", { detail: { threadId: "t", state: "x" } }),
    );
    window.dispatchEvent(new CustomEvent("comments:state", { detail: { state: "live" } }));
    expect(handler).toHaveBeenCalledTimes(1);

    stop();
    reportCommentState("thread-1", "live");
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
