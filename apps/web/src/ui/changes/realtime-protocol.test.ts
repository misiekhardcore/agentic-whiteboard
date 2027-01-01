import { describe, expect, it } from "vitest";

import {
  broadcastChangeKeys,
  failedJoinTopic,
  heartbeatFrame,
  joinFrame,
  joinedTopic,
  renewAuthFrame,
  socketUrl,
} from "./realtime-protocol";

describe("socketUrl", () => {
  it("dials the stack's websocket endpoint with the browser key", () => {
    expect(socketUrl({ url: "http://localhost:8000/", key: "sb_publishable_browser" })).toBe(
      "ws://localhost:8000/realtime/v1/websocket?apikey=sb_publishable_browser&vsn=1.0.0",
    );
  });

  it("keeps a secure stack secure", () => {
    expect(socketUrl({ url: "https://stack.example.com", key: "key with spaces" })).toBe(
      "wss://stack.example.com/realtime/v1/websocket?apikey=key%20with%20spaces&vsn=1.0.0",
    );
  });
});

describe("joinFrame", () => {
  it("asks for a private channel on the prefixed topic, carrying the token", () => {
    const frame = joinFrame({
      topic: "app:user:user-1",
      token: "signed.token.value",
      ref: "join-1",
    });

    expect(frame).toEqual({
      topic: "realtime:app:user:user-1",
      event: "phx_join",
      payload: {
        config: { broadcast: { self: false }, presence: { key: "" }, private: true },
        access_token: "signed.token.value",
      },
      ref: "join-1",
      join_ref: "join-1",
    });
  });
});

describe("broadcastChangeKeys", () => {
  const frame = {
    topic: "realtime:app:org:orbit-9",
    event: "broadcast",
    payload: { event: "changes", payload: { keys: ["workspaces"], at: "2026-11-30T12:00:00Z" } },
  };

  it("reads the keys out of a change broadcast", () => {
    expect(broadcastChangeKeys(frame)).toEqual(["workspaces"]);
  });

  it("ignores another event and a payload that is not a list of names", () => {
    expect(broadcastChangeKeys({ ...frame, payload: { ...frame.payload, event: "other" } })).toBe(
      null,
    );
    expect(
      broadcastChangeKeys({ ...frame, payload: { ...frame.payload, payload: { keys: [1, 2] } } }),
    ).toBeNull();
    expect(
      broadcastChangeKeys({ ...frame, payload: { event: "changes", payload: {} } }),
    ).toBeNull();
    expect(broadcastChangeKeys("not a frame")).toBeNull();
  });
});

describe("failedJoinTopic", () => {
  it("names the topic of a refused join, keeping the colons it contains", () => {
    expect(
      failedJoinTopic({
        event: "phx_reply",
        ref: "join:app:org:orbit-9:4",
        payload: { status: "error", response: { reason: "PrivateOnly" } },
      }),
    ).toBe("app:org:orbit-9");
  });

  it("ignores an accepted join and an unrelated reply", () => {
    expect(
      failedJoinTopic({
        event: "phx_reply",
        ref: "join:app:user:user-1:2",
        payload: { status: "ok" },
      }),
    ).toBeNull();
    expect(failedJoinTopic({ event: "broadcast", ref: "join:x:1" })).toBeNull();
  });
});

describe("joinedTopic", () => {
  it("names the topic of an accepted join, keeping the colons it contains", () => {
    expect(
      joinedTopic({
        event: "phx_reply",
        ref: "join:app:org:orbit-9:4",
        payload: { status: "ok", response: {} },
      }),
    ).toBe("app:org:orbit-9");
  });

  it("ignores a refused join and an unrelated reply", () => {
    expect(
      joinedTopic({
        event: "phx_reply",
        ref: "join:app:user:user-1:2",
        payload: { status: "error" },
      }),
    ).toBeNull();
    expect(joinedTopic({ event: "broadcast", ref: "join:x:1" })).toBeNull();
  });
});

describe("renewal and liveness frames", () => {
  it("renews the token on the phoenix topic", () => {
    expect(renewAuthFrame("new.token", 4)).toEqual({
      topic: "phoenix",
      event: "access_token",
      payload: { access_token: "new.token" },
      ref: "renew-4",
    });
  });

  it("keeps the socket alive", () => {
    expect(heartbeatFrame(7)).toEqual({
      topic: "phoenix",
      event: "heartbeat",
      payload: {},
      ref: "7",
    });
  });
});
