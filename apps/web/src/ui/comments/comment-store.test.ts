import { afterEach, describe, expect, it, vi } from "vitest";

import {
  focusCommentThread,
  getCommentStoreSnapshot,
  reportCommentState,
  resetCommentStore,
  setActiveCommentThread,
  subscribeCommentStore,
} from "./comment-store";

afterEach(() => {
  resetCommentStore();
});

describe("comment store", () => {
  it("delivers a focus request to listeners and stops after unsubscribe", () => {
    const listener = vi.fn();
    const stop = subscribeCommentStore(listener);

    focusCommentThread("thread-1");
    expect(getCommentStoreSnapshot().activeThreadId).toBe("thread-1");
    expect(getCommentStoreSnapshot().focus).toEqual({ threadId: "thread-1", nonce: 1 });
    expect(listener).toHaveBeenCalledTimes(1);

    stop();
    focusCommentThread("thread-2");
    expect(getCommentStoreSnapshot().focus).toEqual({ threadId: "thread-2", nonce: 2 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("stores anchor states without notifying on unchanged values", () => {
    const listener = vi.fn();
    subscribeCommentStore(listener);

    reportCommentState("thread-1", "outdated");
    expect(getCommentStoreSnapshot().threadStates).toEqual({ "thread-1": "outdated" });
    expect(listener).toHaveBeenCalledTimes(1);

    reportCommentState("thread-1", "outdated");
    expect(listener).toHaveBeenCalledTimes(1);

    reportCommentState("thread-1", "live");
    expect(getCommentStoreSnapshot().threadStates).toEqual({ "thread-1": "live" });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("updates the active thread without a focus request", () => {
    const listener = vi.fn();
    subscribeCommentStore(listener);

    setActiveCommentThread("thread-1");
    expect(getCommentStoreSnapshot().activeThreadId).toBe("thread-1");
    expect(getCommentStoreSnapshot().focus.nonce).toBe(0);
    expect(listener).toHaveBeenCalledTimes(1);

    setActiveCommentThread("thread-1");
    expect(listener).toHaveBeenCalledTimes(1);

    setActiveCommentThread(null);
    expect(getCommentStoreSnapshot().activeThreadId).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
