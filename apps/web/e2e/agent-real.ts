import { spawn } from "node:child_process";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";

import {
  REAL_AGENT_CHAT_MODEL,
  REAL_AGENT_CHAT_REPLY,
  REAL_AGENT_CHAT_TOKENS,
  REAL_AGENT_TITLE_MODEL,
  REAL_AGENT_TITLE_REPLY,
  REAL_AGENT_TITLE_TOKENS,
} from "./agent-usage";

const agentPort = Number(process.env.E2E_AGENT_PORT ?? "3200");
const modelPort = Number(process.env.E2E_FAKE_MODEL_PORT ?? "3299");
const agentDir = fileURLToPath(new URL("../../agent/", import.meta.url));
const tsx = fileURLToPath(new URL("../../../node_modules/.bin/tsx", import.meta.url));

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function sendCompletion(response: ServerResponse, model: string, stream: boolean): void {
  const title = model === REAL_AGENT_TITLE_MODEL;
  const tokens = title ? REAL_AGENT_TITLE_TOKENS : REAL_AGENT_CHAT_TOKENS;
  const reply = title ? REAL_AGENT_TITLE_REPLY : REAL_AGENT_CHAT_REPLY;
  const id = "chatcmpl-e2e";
  const created = 0;
  const usage = {
    prompt_tokens: tokens.input,
    completion_tokens: tokens.output,
    total_tokens: tokens.input + tokens.output,
    prompt_tokens_details: { cached_tokens: tokens.cached },
  };

  if (stream) {
    const first = {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: { role: "assistant", content: reply }, finish_reason: null }],
    };
    const last = {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
      usage,
    };

    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(
      `data: ${JSON.stringify(first)}\n\ndata: ${JSON.stringify(last)}\n\ndata: [DONE]\n\n`,
    );
    return;
  }

  response.writeHead(200, { "content-type": "application/json" });
  response.end(
    JSON.stringify({
      id,
      object: "chat.completion",
      created,
      model,
      choices: [
        { index: 0, message: { role: "assistant", content: reply }, finish_reason: "stop" },
      ],
      usage,
    }),
  );
}

const modelServer = createServer((request, response) => {
  void readBody(request)
    .then((raw) => {
      const body =
        raw.length === 0 ? {} : (JSON.parse(raw) as { model?: unknown; stream?: unknown });
      const model = typeof body.model === "string" ? body.model : REAL_AGENT_CHAT_MODEL;
      sendCompletion(response, model, body.stream === true);
    })
    .catch((error: unknown) => {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          error: { message: error instanceof Error ? error.message : String(error) },
        }),
      );
    });
});

modelServer.listen(modelPort, "127.0.0.1", () => {
  const child = spawn(tsx, ["src/index.ts"], {
    cwd: agentDir,
    env: {
      ...process.env,
      AGENT_PORT: String(agentPort),
      CHAT_AI_PROVIDER: "openai",
      CHAT_AI_MODEL: REAL_AGENT_CHAT_MODEL,
      TITLE_AI_PROVIDER: "openai",
      TITLE_AI_MODEL: REAL_AGENT_TITLE_MODEL,
      OPENAI_API_KEY: "e2e-provider-key",
      OPENAI_BASE_URL: `http://127.0.0.1:${modelPort}/v1`,
    },
    stdio: "inherit",
  });

  const stop = () => {
    child.kill("SIGTERM");
    modelServer.close();
  };

  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  child.on("exit", (code) => {
    modelServer.close();
    process.exit(code ?? 1);
  });
});
