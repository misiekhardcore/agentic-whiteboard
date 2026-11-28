#!/usr/bin/env node
/**
 * Checks the running stack answers on its one public entry point, the gateway.
 *
 * Three things are proven, and each is the thing a later slice depends on:
 *
 *   1. REST answers a request made with the server key (`/rest/v1/`).
 *   2. Storage answers with the same key (`/storage/v1/bucket`).
 *   3. A broadcast posted with the server key reaches a socket that joined a
 *      private topic — the delivery path the live-updates design names, with the
 *      `realtime.messages` policy from `supabase-project/utils/realtime-rls.sql`
 *      deciding who may listen.
 *
 * It is a script rather than a manual check: `pnpm stack:check`. Run it after
 * `pnpm db:setup` (and `pnpm db:policies`) against a stack started by
 * `pnpm db:up`.
 */
import { createHmac } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = join(root, ".env");
const env = {
  ...(existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {}),
  ...process.env,
};

const missing = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "JWT_SECRET",
].filter((name) => (env[name] ?? "").length === 0);

if (missing.length > 0) {
  console.error(`[stack] missing ${missing.join(", ")}; run \`pnpm db:env\` first`);
  process.exit(1);
}

const gatewayUrl = env.SUPABASE_URL.replace(/\/$/, "");
const serverKey = env.SUPABASE_SERVICE_ROLE_KEY;
const browserKey = env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const TIMEOUT_MS = 10_000;

function failure(message) {
  return new Error(message);
}

async function expectOk(name, path, init = {}) {
  const response = await fetch(`${gatewayUrl}${path}`, {
    ...init,
    headers: { apikey: serverKey, Authorization: `Bearer ${serverKey}`, ...init.headers },
  });
  const body = await response.text();

  if (!response.ok) {
    throw failure(
      `${name} answered ${response.status} ${response.statusText}: ${body.slice(0, 200)}`,
    );
  }

  console.log(`[stack] ${name} ok (${response.status})`);
  return body;
}

/** An HS256 token the stack verifies, with the person as `sub`. */
function signToken(claims) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = createHmac("sha256", env.JWT_SECRET)
    .update(`${header}.${payload}`)
    .digest("base64url");

  return `${header}.${payload}.${signature}`;
}

/** Messages are queued, so one that arrives between awaits is not lost. */
function messageQueue(socket) {
  const pending = [];
  const waiting = [];

  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    const index = waiting.findIndex((waiter) => waiter.predicate(message));

    if (index === -1) {
      pending.push(message);
      return;
    }

    const [waiter] = waiting.splice(index, 1);
    waiter.resolve(message);
  });

  return {
    next(predicate, description) {
      const index = pending.findIndex(predicate);
      if (index !== -1) return Promise.resolve(pending.splice(index, 1)[0]);

      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(failure(`timed out waiting for ${description}`)),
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

async function realtimeBroadcast() {
  const userId = "user_stack_check";
  const topic = `app:user:${userId}`;
  const event = "changes";
  const payload = { keys: ["workspace:stack-check"], at: new Date().toISOString() };
  const token = signToken({
    role: "authenticated",
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + 300,
  });

  const socketUrl =
    `${gatewayUrl.replace(/^http/, "ws")}/realtime/v1/websocket` +
    `?apikey=${encodeURIComponent(browserKey)}&vsn=1.0.0`;
  const socket = new WebSocket(socketUrl);

  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(failure("the realtime websocket did not open")),
        TIMEOUT_MS,
      );
      socket.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });
      socket.addEventListener("error", () => {
        clearTimeout(timer);
        reject(failure(`could not connect to ${socketUrl}`));
      });
    });

    const messages = messageQueue(socket);

    socket.send(
      JSON.stringify({
        topic,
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
      (message) => message.ref === "join" && message.event === "phx_reply",
      "the realtime join reply",
    );

    if (reply.payload?.status !== "ok") {
      throw failure(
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
      (message) => message.topic === topic && message.event === event,
      `the "${event}" broadcast on ${topic}`,
    );

    if (delivered.payload?.keys?.[0] !== payload.keys[0]) {
      throw failure(`the broadcast arrived with a different payload: ${JSON.stringify(delivered)}`);
    }

    console.log(`[stack] realtime broadcast ok (${topic})`);
  } finally {
    socket.close();
  }
}

try {
  await expectOk("rest", "/rest/v1/");
  await expectOk("storage", "/storage/v1/bucket");
  await realtimeBroadcast();
  console.log("[stack] the gateway serves REST, Storage and Realtime");
} catch (error) {
  console.error(`[stack] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
