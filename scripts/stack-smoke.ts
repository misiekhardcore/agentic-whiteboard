#!/usr/bin/env node
import { createHmac, randomBytes } from "node:crypto";

import { loadEnvironment } from "@v2/config/env";
import { envValue, requiredAll } from "@v2/config/env/read";
import { readJwk, signEs256 } from "@v2/config/stack";
import { isRecord } from "@v2/contracts";

import { repositoryRoot } from "./stack-env";

type Frame = {
  topic?: string;
  event?: string;
  ref?: string;
  payload?: {
    status?: string;
    event?: string;
    payload?: { marker?: string };
    response?: { reason?: string };
  };
};

type Predicate = (frame: Frame) => boolean;

loadEnvironment(repositoryRoot);
const env: Record<string, string | undefined> = process.env;

const STACK_VARIABLES = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_JWT_PRIVATE_KEY",
] as const;

function stackValues(): Record<(typeof STACK_VARIABLES)[number], string> {
  const missing = STACK_VARIABLES.filter((name) => envValue(env, name) === undefined);

  if (missing.length > 0) {
    console.error(`[stack] missing ${missing.join(", ")}; run \`pnpm db:up\` first`);
    process.exit(1);
  }

  return requiredAll(env, STACK_VARIABLES);
}

const stack = stackValues();
const gatewayUrl = stack.SUPABASE_URL.replace(/\/$/, "");
const privateJwk = readJwk(JSON.parse(stack.SUPABASE_JWT_PRIVATE_KEY), "SUPABASE_JWT_PRIVATE_KEY");
const serverKey = stack.SUPABASE_SECRET_KEY;
const browserKey = stack.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const TIMEOUT_MS = 10_000;

function stackHeaders(extra?: RequestInit["headers"]): Headers {
  const headers = new Headers(extra);
  headers.set("apikey", serverKey);
  return headers;
}

async function expectOk(name: string, path: string, init: RequestInit = {}): Promise<string> {
  const response = await fetch(`${gatewayUrl}${path}`, {
    ...init,
    headers: stackHeaders(init.headers),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await response.text();

  if (!response.ok) {
    throw new Error(
      `${name} answered ${response.status} ${response.statusText}: ${body.slice(0, 160)}`,
    );
  }

  return body;
}

function signToken(claims: Record<string, unknown>): string {
  return signEs256(claims, privateJwk);
}

function legacyToken(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", randomBytes(32))
    .update(`${header}.${payload}`)
    .digest("base64url");

  return `${header}.${payload}.${signature}`;
}

function stringOrUndefined(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  return typeof value === "string" ? value : null;
}

function readMarker(value: unknown): { marker?: string } | null | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;

  const marker = stringOrUndefined(value.marker);
  if (marker === null) return null;

  return marker === undefined ? undefined : { marker };
}

function readReason(value: unknown): { reason?: string } | null | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;

  const reason = stringOrUndefined(value.reason);
  if (reason === null) return null;

  return reason === undefined ? undefined : { reason };
}

function readFramePayload(value: unknown): NonNullable<Frame["payload"]> | null | undefined {
  if (value === undefined) return undefined;
  if (!isRecord(value)) return null;

  const status = stringOrUndefined(value.status);
  const event = stringOrUndefined(value.event);
  const payload = readMarker(value.payload);
  const response = readReason(value.response);
  if (status === null || event === null || payload === null || response === null) return null;

  return { status, event, payload, response };
}

function readFrame(value: unknown): Frame | null {
  if (!isRecord(value)) return null;

  const topic = stringOrUndefined(value.topic);
  const event = stringOrUndefined(value.event);
  const ref = value.ref === null ? undefined : stringOrUndefined(value.ref);
  const payload = readFramePayload(value.payload);
  if (topic === null || event === null || ref === null || payload === null) return null;

  return { topic, event, ref, payload };
}

function messageQueue(socket: WebSocket) {
  const pending: Frame[] = [];
  const waiting: Array<{ predicate: Predicate; resolve: (frame: Frame) => void }> = [];

  socket.addEventListener("message", (event) => {
    const message = readFrame(JSON.parse(String(event.data)));
    if (message === null) return;

    const index = waiting.findIndex((waiter) => waiter.predicate(message));

    if (index === -1) {
      pending.push(message);
      return;
    }

    const [waiter] = waiting.splice(index, 1);
    waiter?.resolve(message);
  });

  return {
    next(predicate: Predicate, description: string): Promise<Frame> {
      const index = pending.findIndex(predicate);
      if (index !== -1) {
        const [queued] = pending.splice(index, 1);
        if (queued !== undefined) return Promise.resolve(queued);
      }

      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error(`timed out waiting for ${description}`)),
          TIMEOUT_MS,
        );

        waiting.push({
          predicate,
          resolve: (message) => {
            clearTimeout(timer);
            resolve(message);
          },
        });
      });
    },
  };
}

async function openSocket(socket: WebSocket, url: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("the realtime websocket did not open")),
      TIMEOUT_MS,
    );
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error(`could not connect to ${url}`));
    });
  });
}

function socketUrl(): string {
  return (
    `${gatewayUrl.replace(/^http/, "ws")}/realtime/v1/websocket` +
    `?apikey=${encodeURIComponent(browserKey)}&vsn=1.0.0`
  );
}

async function restRoot(): Promise<void> {
  await expectOk("rest", "/rest/v1/");
}

async function appTables(): Promise<void> {
  const body = await expectOk("workspace table", "/rest/v1/workspace?select=id&limit=5");
  const rows: unknown = JSON.parse(body);
  const ids = Array.isArray(rows)
    ? rows.map((row: { id?: string }) => row.id ?? "").filter((id) => id.length > 0)
    : [];

  if (!ids.includes("ws_demo")) {
    throw new Error(
      `the workspace table answered but not with the seeded row (${ids.join(", ") || "none"}); run \`pnpm db:setup\``,
    );
  }
}

async function storageBuckets(): Promise<void> {
  const body = await expectOk("storage", "/storage/v1/bucket");
  const buckets: unknown = JSON.parse(body);
  console.log(`[stack] storage lists ${Array.isArray(buckets) ? buckets.length : 0} bucket(s)`);
}

async function realtimeBroadcast(): Promise<void> {
  const userId = "user_stack_check";
  const topic = `app:user:${userId}`;
  const socketTopic = `realtime:${topic}`;
  const event = "changes";
  const marker = `stack-check:${Date.now()}`;
  const payload = { keys: ["workspace:stack-check"], marker };
  const token = signToken({
    role: "authenticated",
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  const socket = new WebSocket(socketUrl());

  try {
    await openSocket(socket, socketUrl());

    const messages = messageQueue(socket);

    socket.send(
      JSON.stringify({
        topic: socketTopic,
        event: "phx_join",
        payload: {
          config: { broadcast: { self: false }, presence: { key: "" }, private: true },
          access_token: token,
        },
        ref: "join",
        join_ref: "join",
      }),
    );

    const reply = await messages.next(
      (frame) => frame.ref === "join" && frame.event === "phx_reply",
      "the realtime join reply",
    );

    if (reply.payload?.status !== "ok") {
      throw new Error(
        `joining the private topic was refused: ${JSON.stringify(reply.payload)}. ` +
          "Apply the policy with `pnpm db:policies`.",
      );
    }

    await expectOk("realtime broadcast", "/realtime/v1/api/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ topic, event, payload, private: true }] }),
    });

    const delivered = await messages.next(
      (frame) =>
        frame.event === "broadcast" &&
        frame.payload?.event === event &&
        frame.payload?.payload?.marker === marker,
      `the "${event}" broadcast on ${topic}`,
    );

    console.log(`[stack] realtime delivered ${JSON.stringify(delivered.payload?.payload)}`);
  } finally {
    socket.close();
  }
}

async function publicChannelRejected(): Promise<void> {
  const socket = new WebSocket(socketUrl());

  try {
    await openSocket(socket, socketUrl());

    const messages = messageQueue(socket);

    socket.send(
      JSON.stringify({
        topic: "realtime:app:user:user_stack_check",
        event: "phx_join",
        payload: { config: { broadcast: { self: false }, presence: { key: "" } } },
        ref: "public-join",
        join_ref: "public-join",
      }),
    );

    const reply = await messages.next(
      (frame) => frame.ref === "public-join" && frame.event === "phx_reply",
      "the public join reply",
    );

    if (reply.payload?.status === "ok") {
      throw new Error(
        "a public channel join was accepted: public channel access is on. " +
          "Apply the tenant setting with `pnpm db:policies`.",
      );
    }

    const reason = reply.payload?.response?.reason ?? "";
    if (!reason.startsWith("PrivateOnly")) {
      throw new Error(
        `the public join was refused for another reason: ${JSON.stringify(reply.payload)}`,
      );
    }

    console.log("[stack] realtime refused a public channel with PrivateOnly");
  } finally {
    socket.close();
  }
}

async function legacyTokensRefused(): Promise<void> {
  const token = legacyToken({
    role: "service_role",
    iss: "supabase",
    exp: Math.floor(Date.now() / 1000) + 300,
  });
  const failures: string[] = [];

  for (const [name, path] of [
    ["rest", "/rest/v1/workspace?select=id&limit=1"],
    ["storage", "/storage/v1/bucket"],
  ] as const) {
    const response = await fetch(`${gatewayUrl}${path}`, {
      headers: { apikey: serverKey, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    await response.text();

    if (response.ok) failures.push(`${name} accepted an HS256 token`);
  }

  const socket = new WebSocket(socketUrl());

  try {
    await openSocket(socket, socketUrl());

    const messages = messageQueue(socket);

    socket.send(
      JSON.stringify({
        topic: "realtime:app:user:user_stack_check",
        event: "phx_join",
        payload: {
          config: { broadcast: { self: false }, presence: { key: "" }, private: true },
          access_token: token,
        },
        ref: "legacy-join",
        join_ref: "legacy-join",
      }),
    );

    const reply = await messages.next(
      (frame) => frame.ref === "legacy-join" && frame.event === "phx_reply",
      "the HS256 join reply",
    );

    if (reply.payload?.status === "ok") failures.push("realtime accepted an HS256 token");
  } finally {
    socket.close();
  }

  if (failures.length > 0) {
    throw new Error(
      `${failures.join("; ")}: a symmetric key is still in JWT_JWKS, or a service kept its HS256 fallback`,
    );
  }

  console.log("[stack] rest, storage and realtime refused an HS256 token");
}

const checks: Array<[name: string, run: () => Promise<void>]> = [
  ["rest", restRoot],
  ["app tables over REST", appTables],
  ["storage", storageBuckets],
  ["realtime broadcast", realtimeBroadcast],
  ["realtime refuses public channels", publicChannelRejected],
  ["legacy tokens", legacyTokensRefused],
];

const failures: string[] = [];

for (const [name, run] of checks) {
  try {
    await run();
    console.log(`[stack] ${name} ok`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    failures.push(`${name}: ${message}`);
    console.error(`[stack] ${name} failed: ${message}`);
  }
}

if (failures.length > 0) {
  if (process.env.GITHUB_ACTIONS === "true") {
    for (const failure of failures) {
      console.log(
        `::error file=scripts/stack-smoke.ts,line=1,title=stack:check::${failure.replaceAll("\n", " ")}`,
      );
    }
  }

  process.exitCode = 1;
} else {
  console.log("[stack] the gateway serves REST, the app's tables, Storage and Realtime");
}
