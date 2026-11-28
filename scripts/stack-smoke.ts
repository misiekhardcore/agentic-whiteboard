#!/usr/bin/env node
/**
 * Checks the running stack answers on its one public entry point, the gateway.
 *
 * Six things are proven, and each is the thing a later slice depends on:
 *
 *   1. REST answers a request made with the server key (`/rest/v1/`).
 *   2. The app's tables are served, so Studio's table editor and `/rest/v1/`
 *      are looking at the migrated schema (`/rest/v1/workspace`).
 *   3. Storage answers with the same key (`/storage/v1/bucket`).
 *   4. A broadcast posted with the server key reaches a socket joined on a
 *      private topic, which is the `realtime.messages` policy from
 *      `supabase/utils/realtime-rls.sql` deciding who may listen.
 *   5. A join that does not ask for a private channel is refused with
 *      `PrivateOnly`: with public channel access on, Realtime skips that policy
 *      entirely, and the client that forgot `private: true` would quietly
 *      receive nothing instead of failing.
 *   6. An HS256 token signed with a secret the stack does not know is refused by
 *      REST, Storage and the Realtime socket. The stack has no symmetric key
 *      left to verify one with, and this is what says so out loud.
 *
 * Every probe runs even when an earlier one failed, so one CI run reports every
 * broken path instead of only the first. It is a script rather than a manual
 * check: `pnpm stack:check`, after `pnpm db:setup` against a stack started by
 * `pnpm db:up`.
 */
import { createHmac, randomBytes } from "node:crypto";

import { loadEnvironment } from "@v2/config/env";
import { type Jwk, signEs256 } from "@v2/config/stack";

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

// The same layering the app uses, so a `.env.local` this machine keeps is read
// here too instead of checking against values the app never sees.
loadEnvironment(repositoryRoot);
const env: Record<string, string | undefined> = process.env;

const missing = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_JWT_PRIVATE_KEY",
].filter((name) => (env[name] ?? "").length === 0);

if (missing.length > 0) {
  console.error(`[stack] missing ${missing.join(", ")}; run \`pnpm db:up\` first`);
  process.exit(1);
}

const gatewayUrl = (env.SUPABASE_URL as string).replace(/\/$/, "");
const privateJwk = JSON.parse(env.SUPABASE_JWT_PRIVATE_KEY as string) as Jwk;
const serverKey = env.SUPABASE_SECRET_KEY as string;
const browserKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string;

const TIMEOUT_MS = 10_000;

/**
 * The stack's own README: send the key in the `apikey` header. The gateway
 * turns it into the Authorization header downstream, so sending a Bearer line
 * of our own would only be a second, competing source of truth.
 */
function stackHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return { apikey: serverKey, ...extra };
}

async function expectOk(name: string, path: string, init: RequestInit = {}): Promise<string> {
  const response = await fetch(`${gatewayUrl}${path}`, {
    ...init,
    headers: stackHeaders(init.headers as Record<string, string> | undefined),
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

/** An ES256 token the stack verifies, with the person as `sub`. */
function signToken(claims: Record<string, unknown>): string {
  return signEs256(claims, privateJwk);
}

/** The generation the stack no longer has any key for. */
function legacyToken(claims: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", randomBytes(32))
    .update(`${header}.${payload}`)
    .digest("base64url");

  return `${header}.${payload}.${signature}`;
}

/** Messages are queued, so one that arrives between awaits is not lost. */
function messageQueue(socket: WebSocket) {
  const pending: Frame[] = [];
  const waiting: Array<{ predicate: Predicate; resolve: (frame: Frame) => void }> = [];

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as Frame;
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
  // The seeded demo workspace proves the migration and seed landed, and that
  // PostgREST serves the schema Studio shows.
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
  // Realtime addresses a channel as `realtime:<topic>` on the socket and strips
  // that prefix before `realtime.topic()` hands the name to the policy, while
  // the HTTP broadcast endpoint takes the bare topic. Both forms are needed.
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

    // The server publishes with the secret key; only SELECT is granted to a
    // browser, so a listener socket can never publish to its own topic.
    await expectOk("realtime broadcast", "/realtime/v1/api/broadcast", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messages: [{ topic, event, payload, private: true }] }),
    });

    // A delivered broadcast is an outer `broadcast` frame carrying the event
    // and the payload the publisher sent -- the inner event, not the frame's.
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

/**
 * Public channel access is a tenant setting, not a policy: while it is on, no
 * `realtime.messages` policy runs and anyone holding the anon key can join any
 * topic. A client that forgets `private: true` has to fail loudly here.
 */
async function publicChannelRejected(): Promise<void> {
  const socket = new WebSocket(socketUrl());

  try {
    await openSocket(socket, socketUrl());

    const messages = messageQueue(socket);

    socket.send(
      JSON.stringify({
        topic: "realtime:app:user:user_stack_check",
        event: "phx_join",
        // No `private: true` - the mistake this probe exists to catch.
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

    // Realtime sends the code with its explanation: "PrivateOnly: This project
    // only allows private channels".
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

/**
 * The old generation is not "unused", it is unverifiable: `JWT_JWKS` carries one
 * EC key and no `oct` entry, so an HS256 token has nothing to match. Signing one
 * with a secret the stack has never seen is the cheapest way to prove it.
 */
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
  // A file-anchored annotation survives log truncation in the Actions UI and
  // in the API, which is what makes a failing stack job diagnosable from
  // outside. Without `file`/`line` GitHub does not attach it to the check run.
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
