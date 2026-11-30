/** The event a socket listens for; it carries keys, never rows. */
export const CHANGE_EVENT = "changes";

/**
 * Renew before the 30 minute token expires, so a joined channel never reaches
 * the moment its token is refused. Renewal is not optional: a membership is
 * checked at join, so a stale token would keep a removed member's socket alive.
 */
export const TOKEN_RENEW_MS = 25 * 60 * 1_000;

/** Phoenix drops an idle socket; a heartbeat keeps it joined. */
export const HEARTBEAT_MS = 30_000;

/** A join can lose a race with the gateway; three tries is the accepted budget. */
export const JOIN_RETRY_DELAYS_MS = [1_000, 2_000, 4_000] as const;

export type SocketTarget = {
  /** The gateway as a browser dials it. */
  url: string;
  /** The browser-safe key. */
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
  payload: Record<string, never>;
  ref: string;
};

/** Realtime's websocket endpoint, over ws:// or wss:// to match the stack. */
export function socketUrl({ url, key }: SocketTarget): string {
  const base = url.replace(/\/+$/, "").replace(/^http/, "ws");
  return `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`;
}

/**
 * Joins a private channel. `private: true` is not decorative: with the tenant's
 * public access off, an unmarked join is refused with `PrivateOnly`, and
 * without it the socket would hear nothing while looking healthy.
 */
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
    // A socket addresses a channel as `realtime:<topic>`; Realtime strips the
    // prefix before the policy sees `realtime.topic()`.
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

/** Renews the socket's token in place, without dropping its channels. */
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

/**
 * The topic whose join was refused, or `null` for any other frame. A join ref
 * carries the topic, because the reply names the channel only by its ref. The
 * topic itself can contain colons (`app:user:<id>`), so only the trailing
 * sequence is stripped.
 */
export function failedJoinTopic(frame: unknown): string | null {
  if (!isRecord(frame) || frame.event !== "phx_reply") return null;
  if (!isRecord(frame.payload) || frame.payload.status !== "error") return null;
  if (typeof frame.ref !== "string" || !frame.ref.startsWith("join:")) return null;

  const topic = frame.ref.slice("join:".length).replace(/:\d+$/, "");
  return topic.length === 0 ? null : topic;
}

/**
 * The keys out of a delivered change broadcast, or `null` for any other frame.
 * Everything here is untrusted socket data, so the shape is checked rather than
 * assumed: a malformed payload must re-read nothing, not throw.
 */
export function broadcastChangeKeys(frame: unknown): string[] | null {
  if (!isRecord(frame) || frame.event !== "broadcast") return null;
  if (!isRecord(frame.payload) || frame.payload.event !== CHANGE_EVENT) return null;
  if (!isRecord(frame.payload.payload)) return null;

  const keys = frame.payload.payload.keys;
  if (!Array.isArray(keys) || keys.length === 0) return null;
  if (!keys.every((key): key is string => typeof key === "string" && key.length > 0)) return null;

  return keys;
}
