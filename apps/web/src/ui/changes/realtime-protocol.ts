export const CHANGE_EVENT = "changes";

export const TOKEN_RENEW_MS = 25 * 60 * 1_000;

export const HEARTBEAT_MS = 30_000;

export const JOIN_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

export type SocketTarget = {
  url: string;
  key: string;
};

export type JoinFrame = {
  topic: string;
  event: "phx_join";
  payload: {
    config: { broadcast: { self: boolean }; presence: { key: string }; private: true };
    access_token: string;
  };
  ref: string;
  join_ref: string;
};

export type AuthFrame = {
  topic: "phoenix";
  event: "access_token";
  payload: { access_token: string };
  ref: string;
};

export type HeartbeatFrame = {
  topic: "phoenix";
  event: "heartbeat";
  payload: Record<string, unknown>;
  ref: string;
};

export function socketUrl({ url, key }: SocketTarget): string {
  const base = url.replace(/\/+$/, "").replace(/^http/, "ws");
  return `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`;
}

export function joinFrame({
  topic,
  token,
  ref,
}: {
  topic: string;
  token: string;
  ref: string;
}): JoinFrame {
  return {
    topic: `realtime:${topic}`,
    event: "phx_join",
    payload: {
      config: { broadcast: { self: false }, presence: { key: "" }, private: true },
      access_token: token,
    },
    ref,
    join_ref: ref,
  };
}

export function renewAuthFrame(token: string, sequence: number): AuthFrame {
  return {
    topic: "phoenix",
    event: "access_token",
    payload: { access_token: token },
    ref: `renew-${sequence}`,
  };
}

export function heartbeatFrame(sequence: number): HeartbeatFrame {
  return { topic: "phoenix", event: "heartbeat", payload: {}, ref: `${sequence}` };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function joinReplyTopic(frame: unknown, status: "ok" | "error"): string | null {
  if (!isRecord(frame) || frame.event !== "phx_reply") return null;
  if (!isRecord(frame.payload) || frame.payload.status !== status) return null;
  if (typeof frame.ref !== "string" || !frame.ref.startsWith("join:")) return null;

  const topic = frame.ref.slice("join:".length).replace(/:\d+$/, "");
  return topic.length === 0 ? null : topic;
}

export function failedJoinTopic(frame: unknown): string | null {
  return joinReplyTopic(frame, "error");
}

export function joinedTopic(frame: unknown): string | null {
  return joinReplyTopic(frame, "ok");
}

export function broadcastChangeKeys(frame: unknown): string[] | null {
  if (!isRecord(frame) || frame.event !== "broadcast") return null;
  if (!isRecord(frame.payload) || frame.payload.event !== CHANGE_EVENT) return null;
  if (!isRecord(frame.payload.payload)) return null;

  const keys = frame.payload.payload.keys;
  if (!Array.isArray(keys) || keys.length === 0) return null;
  if (!keys.every((key): key is string => typeof key === "string" && key.length > 0)) return null;

  return keys;
}
