#!/usr/bin/env node
/* global process, console, URL */
/**
 * Stands in for the gateway's broadcast endpoint in the cheap end-to-end run.
 *
 * Publication is not delivery: a sink can prove that a capability published the
 * right keys to the right topic, but only a real socket proves the policy, the
 * channel name and the gateway route. The default suite points
 * `REALTIME_BROADCAST_URL` here, so a capability that stops publishing - or a
 * topic that drifts from `supabase/utils/realtime-rls.sql` - fails without a
 * stack. `pnpm test:e2e:realtime` starts no sink and expects the real stack.
 *
 *   POST /realtime/v1/api/broadcast   record the messages, answer 202
 *   GET  /messages                    read what was recorded
 *   DELETE /messages                  forget it, so a spec can assert one action
 *   GET  /health                      readiness
 */
import { createServer } from "node:http";

const port = Number(process.env.BROADCAST_SINK_PORT ?? 3300);
const messages = [];

function json(response, status, body) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const server = createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://127.0.0.1:${port}`);

  if (request.method === "POST" && url.pathname === "/realtime/v1/api/broadcast") {
    let body = "";

    request.on("data", (chunk) => {
      body += chunk;
    });

    request.on("end", () => {
      let parsed;
      try {
        parsed = JSON.parse(body);
      } catch {
        json(response, 400, { error: "the body is not JSON" });
        return;
      }

      const received = Array.isArray(parsed.messages) ? parsed.messages : [];
      for (const message of received) {
        messages.push({ ...message, receivedAt: Date.now() });
      }

      json(response, 202, {});
    });

    return;
  }

  if (url.pathname === "/messages" && request.method === "GET") {
    json(response, 200, { messages });
    return;
  }

  if (url.pathname === "/messages" && request.method === "DELETE") {
    messages.length = 0;
    response.writeHead(204).end();
    return;
  }

  if (url.pathname === "/health") {
    response.writeHead(200, { "content-type": "text/plain" }).end("ok");
    return;
  }

  response.writeHead(404).end();
});

server.listen(port, "127.0.0.1", () => {
  console.log(`[broadcast-sink] listening on http://127.0.0.1:${port}`);
});
