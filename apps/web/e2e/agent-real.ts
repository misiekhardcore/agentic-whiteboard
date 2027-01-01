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

type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type ChatMessage = {
  role?: unknown;
  content?: unknown;
  tool_call_id?: unknown;
  name?: unknown;
};

const planArgs = {
  title: "Usage e2e plan",
  steps: [{ title: "Answer the question", status: "running" }],
};

function messageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .flatMap((block) => {
      if (typeof block === "string") return [block];
      if (typeof block !== "object" || block === null) return [];
      const text = (block as { text?: unknown }).text;
      return typeof text === "string" ? [text] : [];
    })
    .join("");
}

function lastHumanText(messages: readonly ChatMessage[]): string {
  const human = [...messages].reverse().find((message) => message.role === "user");
  return human === undefined ? "" : messageText(human.content);
}

function toolContents(messages: readonly ChatMessage[]): string[] {
  return messages
    .filter((message) => message.role === "tool")
    .map((message) => messageText(message.content));
}

function workspaceIdOf(messages: readonly ChatMessage[]): string {
  const system = messages.find((message) => message.role === "system");
  const match = /This conversation is in the workspace ([0-9a-fA-F-]{36})\./.exec(
    system === undefined ? "" : messageText(system.content),
  );
  return match?.[1] ?? "";
}

function chooseCall(input: {
  messages: readonly ChatMessage[];
  tools: { function?: { name?: unknown } }[];
  lastHuman: string;
  hasToolResult: boolean;
}): ToolCall | null {
  if (input.hasToolResult) return null;
  const names = new Set(
    input.tools
      .map((tool) => tool.function?.name)
      .filter((name): name is string => typeof name === "string"),
  );

  if (/help/i.test(input.lastHuman) && names.has("help_search")) {
    return {
      id: "call_help_search",
      type: "function" as const,
      function: {
        name: "help_search",
        arguments: JSON.stringify({ query: input.lastHuman }),
      },
    };
  }

  if (/archive/i.test(input.lastHuman) && names.has("workspace_archive")) {
    return {
      id: "call_workspace_archive",
      type: "function" as const,
      function: {
        name: "workspace_archive",
        arguments: JSON.stringify({ workspaceId: workspaceIdOf(input.messages) }),
      },
    };
  }

  if (/share/i.test(input.lastHuman) && names.has("workspace_share_create")) {
    return {
      id: "call_workspace_share_create",
      type: "function" as const,
      function: {
        name: "workspace_share_create",
        arguments: JSON.stringify({ workspaceId: workspaceIdOf(input.messages) }),
      },
    };
  }

  if (!names.has("update_plan")) return null;
  return {
    id: "call_update_plan",
    type: "function" as const,
    function: { name: "update_plan", arguments: JSON.stringify(planArgs) },
  };
}

function replyOverride(messages: readonly ChatMessage[], lastHuman: string): string | undefined {
  const tools = toolContents(messages);
  if (tools.length === 0) return undefined;

  if (/help/i.test(lastHuman)) {
    for (const content of tools) {
      try {
        const parsed = JSON.parse(content) as {
          passages?: { title?: unknown; excerpt?: unknown; url?: unknown }[];
        };
        const passage = parsed.passages?.[0];
        if (
          passage !== undefined &&
          typeof passage.title === "string" &&
          typeof passage.excerpt === "string" &&
          typeof passage.url === "string"
        ) {
          return `${passage.excerpt}\n\nFrom: [${passage.title}](${passage.url})`;
        }
      } catch {
        continue;
      }
    }
  }

  if (/archive/i.test(lastHuman)) {
    return tools.some((content) => content.includes("did not approve"))
      ? "I did not archive it."
      : "Archived.";
  }

  if (/share/i.test(lastHuman)) {
    for (const content of tools) {
      try {
        const parsed = JSON.parse(content) as { error?: unknown };
        if (typeof parsed.error === "string") return parsed.error;
      } catch {
        continue;
      }
    }
  }

  return undefined;
}

function sendCompletion(
  response: ServerResponse,
  model: string,
  stream: boolean,
  toolCall: ToolCall | null,
  override?: string,
): void {
  const title = model === REAL_AGENT_TITLE_MODEL;
  const tokens = title ? REAL_AGENT_TITLE_TOKENS : REAL_AGENT_CHAT_TOKENS;
  const reply = title ? REAL_AGENT_TITLE_REPLY : (override ?? REAL_AGENT_CHAT_REPLY);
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
      choices: [
        {
          index: 0,
          delta:
            toolCall === null
              ? { role: "assistant", content: reply }
              : {
                  role: "assistant",
                  tool_calls: [
                    {
                      index: 0,
                      id: toolCall.id,
                      type: "function",
                      function: {
                        name: toolCall.function.name,
                        arguments: toolCall.function.arguments,
                      },
                    },
                  ],
                },
          finish_reason: null,
        },
      ],
    };
    const last = {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [
        {
          index: 0,
          delta: {},
          finish_reason: toolCall === null ? "stop" : "tool_calls",
        },
      ],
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
        {
          index: 0,
          message:
            toolCall === null
              ? { role: "assistant", content: reply }
              : { role: "assistant", content: null, tool_calls: [toolCall] },
          finish_reason: toolCall === null ? "stop" : "tool_calls",
        },
      ],
      usage,
    }),
  );
}

const modelServer = createServer((request, response) => {
  const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  void readBody(request)
    .then((raw) => {
      const body =
        raw.length === 0
          ? {}
          : (JSON.parse(raw) as {
              model?: unknown;
              input?: unknown;
              stream?: unknown;
              messages?: ChatMessage[];
              tools?: { function?: { name?: unknown } }[];
            });
      if (path.endsWith("/embeddings")) {
        const inputs = Array.isArray(body.input) ? body.input : [body.input ?? ""];
        const vector = [1, ...Array.from({ length: 767 }, () => 0)];
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            object: "list",
            data: inputs.map((_, index) => ({ object: "embedding", index, embedding: vector })),
            model: typeof body.model === "string" ? body.model : "e2e-embedding-model",
            usage: { prompt_tokens: inputs.length, total_tokens: inputs.length },
          }),
        );
        return;
      }

      const model = typeof body.model === "string" ? body.model : REAL_AGENT_CHAT_MODEL;
      const tools = Array.isArray(body.tools) ? body.tools : [];
      const messages = body.messages ?? [];
      const lastHuman = lastHumanText(messages);
      const hasToolResult = messages.some((message) => message.role === "tool");
      const toolCall = chooseCall({ messages, tools, lastHuman, hasToolResult });
      const override = replyOverride(messages, lastHuman);
      sendCompletion(response, model, body.stream === true, toolCall, override);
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
      RAG_AI_PROVIDER: "openai",
      RAG_AI_MODEL: "e2e-embedding-model",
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
