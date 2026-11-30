"use client";

import { useEffect } from "react";

import {
  HEARTBEAT_MS,
  JOIN_RETRY_DELAYS_MS,
  TOKEN_RENEW_MS,
  broadcastChangeKeys,
  failedJoinTopic,
  heartbeatFrame,
  joinFrame,
  renewAuthFrame,
  socketUrl,
} from "./realtime-protocol";

/** The route that mints this session's token and names its topics. */
export const REALTIME_TOKEN_PATH = "/api/realtime/token";

type TokenResponse = {
  url: string;
  key: string;
  token: string;
  topics: string[];
};

/**
 * Owns the socket: joins the two topics the server named, renews the token
 * before it expires, retries a failed join three times, and reconnects with a
 * fresh token after a drop. It never subscribes on a page that did not ask, so a
 * public page opens nothing that could only answer 401.
 */
export function useChangeChannels({
  enabled,
  onKeys,
  onReconnect,
}: {
  enabled: boolean;
  onKeys: (keys: readonly string[]) => void;
  onReconnect?: () => void;
}): void {
  useEffect(() => {
    if (!enabled) return;

    let socket: WebSocket | null = null;
    let stopped = false;
    let token = "";
    let topics: string[] = [];
    let reference = 0;
    let reconnects = 0;
    let subscribed = false;
    const retries = new Map<string, number>();
    const timers = new Set<ReturnType<typeof setTimeout>>();
    let heartbeat: ReturnType<typeof setInterval> | undefined;
    let renewal: ReturnType<typeof setTimeout> | undefined;

    const later = (task: () => void, delay: number): void => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        task();
      }, delay);
      timers.add(timer);
    };

    const stop = (): void => {
      stopped = true;
      if (heartbeat !== undefined) clearInterval(heartbeat);
      if (renewal !== undefined) clearTimeout(renewal);
      for (const timer of timers) clearTimeout(timer);
      socket?.close();
    };

    const send = (frame: unknown): void => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(frame));
    };

    const join = (topic: string): void => {
      send(joinFrame({ topic, token, ref: `join:${topic}:${++reference}` }));
    };

    const retryJoin = (topic: string): void => {
      const attempt = retries.get(topic) ?? 0;
      const delay = JOIN_RETRY_DELAYS_MS[attempt];
      // Three tries, then the topic stays lost rather than looping forever.
      if (delay === undefined) return;
      retries.set(topic, attempt + 1);
      later(() => join(topic), delay);
    };

    const renew = async (): Promise<void> => {
      try {
        const response = await fetch(REALTIME_TOKEN_PATH, { cache: "no-store" });
        // A token past its expiry without renewal loses the topic: the socket is
        // closed rather than left subscribed with a credential it cannot prove.
        if (response.status !== 200) {
          stop();
          return;
        }

        const next = (await response.json()) as TokenResponse;
        token = next.token;
        send(renewAuthFrame(token, ++reference));
        renewal = setTimeout(() => void renew(), TOKEN_RENEW_MS);
      } catch {
        stop();
      }
    };

    const connect = async (): Promise<void> => {
      try {
        const response = await fetch(REALTIME_TOKEN_PATH, { cache: "no-store" });
        // No session (401) or no stack (204): there is nothing to join, and
        // every page still renders from the database on navigation.
        if (stopped || response.status !== 200) return;

        const config = (await response.json()) as TokenResponse;
        token = config.token;
        topics = config.topics;
        retries.clear();
        socket = new WebSocket(socketUrl({ url: config.url, key: config.key }));

        socket.addEventListener("open", () => {
          reconnects = 0;
          for (const topic of topics) join(topic);
          if (subscribed) onReconnect?.();
          subscribed = true;
          heartbeat = setInterval(() => send(heartbeatFrame(++reference)), HEARTBEAT_MS);
          renewal = setTimeout(() => void renew(), TOKEN_RENEW_MS);
        });

        socket.addEventListener("message", (event) => {
          let frame: unknown;
          try {
            frame = JSON.parse(String(event.data));
          } catch {
            return;
          }

          const keys = broadcastChangeKeys(frame);
          if (keys !== null) {
            onKeys(keys);
            return;
          }

          const topic = failedJoinTopic(frame);
          if (topic !== null) retryJoin(topic);
        });

        socket.addEventListener("close", () => {
          if (stopped) return;
          if (heartbeat !== undefined) clearInterval(heartbeat);
          if (renewal !== undefined) clearTimeout(renewal);

          const delay = JOIN_RETRY_DELAYS_MS[reconnects];
          if (delay === undefined) return;
          reconnects += 1;
          // A fresh token, because the dropped socket's may have expired too.
          later(() => void connect(), delay);
        });
      } catch {
        // An unreachable stack is not an error: the app is honest without a
        // socket instead of logging failed requests on every page.
      }
    };

    void connect();

    return stop;
  }, [enabled, onKeys, onReconnect]);
}
