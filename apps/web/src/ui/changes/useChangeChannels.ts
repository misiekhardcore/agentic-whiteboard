"use client";

import { isRecord } from "@v2/contracts";
import { useEffect } from "react";

import {
  HEARTBEAT_MS,
  JOIN_RETRY_DELAYS_MS,
  TOKEN_RENEW_MS,
  broadcastChangeKeys,
  failedJoinTopic,
  heartbeatFrame,
  joinFrame,
  joinedTopic,
  renewAuthFrame,
  socketUrl,
} from "./realtime-protocol";

import { apiClient, apiOutcome } from "@/src/api/client";

type TokenResponse = {
  url: string;
  key: string;
  token: string;
  topics: string[];
};

function isTokenResponse(value: unknown): value is TokenResponse {
  return (
    isRecord(value) &&
    typeof value.url === "string" &&
    typeof value.key === "string" &&
    typeof value.token === "string" &&
    Array.isArray(value.topics) &&
    value.topics.every((topic) => typeof topic === "string")
  );
}

async function readRealtimeToken(): Promise<TokenResponse | null> {
  const outcome = await apiOutcome(
    () =>
      apiClient().api.realtime.token.$get(undefined, {
        init: { cache: "no-store" },
      }),
    (body) => (isTokenResponse(body) ? body : null),
    "The realtime token could not be read.",
  );

  if (!outcome.ok) return null;

  return { url: outcome.url, key: outcome.key, token: outcome.token, topics: outcome.topics };
}

export function useChangeChannels({
  enabled,
  onKeys,
  onSubscribed,
}: {
  enabled: boolean;
  onKeys: (keys: readonly string[]) => void;
  onSubscribed?: () => void;
}): void {
  useEffect(() => {
    if (!enabled) return;

    let socket: WebSocket | null = null;
    let stopped = false;
    let token = "";
    let topics: string[] = [];
    let reference = 0;
    let reconnects = 0;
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
      if (delay === undefined) return;
      retries.set(topic, attempt + 1);
      later(() => join(topic), delay);
    };

    const renew = async (): Promise<void> => {
      const next = await readRealtimeToken();
      if (next === null) {
        stop();
        return;
      }

      token = next.token;
      send(renewAuthFrame(token, ++reference));
      renewal = setTimeout(() => void renew(), TOKEN_RENEW_MS);
    };

    const connect = async (): Promise<void> => {
      try {
        const config = await readRealtimeToken();
        if (stopped || config === null) return;

        token = config.token;
        topics = config.topics;
        retries.clear();
        socket = new WebSocket(socketUrl({ url: config.url, key: config.key }));

        let subscribed = false;

        socket.addEventListener("open", () => {
          reconnects = 0;
          for (const topic of topics) join(topic);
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

          if (joinedTopic(frame) !== null) {
            if (!subscribed) {
              subscribed = true;
              onSubscribed?.();
            }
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
          later(() => void connect(), delay);
        });
      } catch (error) {
        console.error("[changes] channel join failed", error);
      }
    };

    void connect();

    return stop;
  }, [enabled, onKeys, onSubscribed]);
}
