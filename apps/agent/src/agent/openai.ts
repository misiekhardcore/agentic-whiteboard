import type { ChatMessage, ModelEvent, ModelPort, ToolSchema } from "./graph";

export type OpenAiConfig = {
  baseUrl: string;
  model: string;
  apiKey?: string;
};

export type GroqConfig = {
  baseUrl?: string;
  model: string;
  apiKey?: string;
};

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

type ProviderToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type ProviderMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ProviderToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The one translation from the checkpoint's dialect to the provider's. It lives
 * here, behind the model port, so no provider type reaches another process.
 */
export function toProviderMessages(messages: readonly ChatMessage[]): ProviderMessage[] {
  return messages.map((message) => {
    if (message.role === "user") {
      return { role: "user", content: message.text };
    }

    if (message.role === "assistant") {
      const toolCalls = message.toolCalls.map((call) => ({
        id: call.id,
        type: "function" as const,
        function: { name: call.name, arguments: JSON.stringify(call.input) },
      }));

      return {
        role: "assistant",
        content: message.text.length > 0 ? message.text : null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      };
    }

    return {
      role: "tool",
      tool_call_id: message.toolCallId,
      content: JSON.stringify(message.output),
    };
  });
}

function toolDefinitions(tools: readonly ToolSchema[]) {
  return tools.map((tool) => ({
    type: "function" as const,
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

function parseArguments(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return {};
  }
}

type AccumulatedCall = { id: string; name: string; arguments: string };

/**
 * Reads the provider's SSE stream. Text arrives as deltas; a tool call's name
 * and arguments arrive in fragments keyed by index, so they are only complete
 * once the stream ends.
 */
async function* eventsFrom(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ModelEvent, void, undefined> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const calls = new Map<number, AccumulatedCall>();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";

      for (const block of blocks) {
        const data = block
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice("data:".length).trim())
          .join("");

        if (data.length === 0) continue;
        if (data === "[DONE]") {
          yield* flushCalls(calls);
          yield { type: "done" };
          return;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(data) as unknown;
        } catch {
          continue;
        }

        const choices = isRecord(parsed) ? parsed.choices : undefined;
        const choice = Array.isArray(choices) && isRecord(choices[0]) ? choices[0] : undefined;
        const delta = choice !== undefined && isRecord(choice.delta) ? choice.delta : undefined;
        if (delta === undefined) continue;

        if (typeof delta.content === "string" && delta.content.length > 0) {
          yield { type: "text-delta", delta: delta.content };
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const raw of delta.tool_calls) {
            if (!isRecord(raw)) continue;
            const index = typeof raw.index === "number" ? raw.index : 0;
            const current = calls.get(index) ?? { id: "", name: "", arguments: "" };

            if (typeof raw.id === "string") current.id = raw.id;
            if (isRecord(raw.function)) {
              if (typeof raw.function.name === "string") current.name = raw.function.name;
              if (typeof raw.function.arguments === "string") {
                current.arguments += raw.function.arguments;
              }
            }

            calls.set(index, current);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  yield* flushCalls(calls);
  yield { type: "done" };
}

function* flushCalls(calls: Map<number, AccumulatedCall>): Generator<ModelEvent, void, undefined> {
  const ordered = [...calls.entries()].sort(([left], [right]) => left - right);

  for (const [index, call] of ordered) {
    if (call.name.length === 0) continue;

    yield {
      type: "tool-call",
      call: {
        id: call.id.length > 0 ? call.id : `call-${index}`,
        name: call.name,
        input: parseArguments(call.arguments),
      },
    };
  }
}

/**
 * The service's one model client. `fetch` is injected so the e2e suite can
 * point it at a scripted OpenAI-compatible server instead of a provider.
 */
export function createOpenAiModel(config: OpenAiConfig, fetchImpl: FetchLike = fetch): ModelPort {
  return {
    async *stream(request, options = {}) {
      const response = await fetchImpl(`${config.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(config.apiKey === undefined ? {} : { authorization: `Bearer ${config.apiKey}` }),
        },
        body: JSON.stringify({
          model: config.model,
          messages: toProviderMessages(request.messages),
          tools: toolDefinitions(request.tools),
          stream: true,
        }),
        ...(options.signal === undefined ? {} : { signal: options.signal }),
      });

      if (!response.ok) {
        throw new Error(`The model provider answered ${response.status}.`);
      }

      if (response.body === null) {
        throw new Error("The model provider answered without a body.");
      }

      yield* eventsFrom(response.body);
    },
  };
}

/** Groq serves the same dialect at its own endpoint. */
export const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

/**
 * Groq speaks the OpenAI-compatible dialect, so it reuses the one client and
 * only supplies its own endpoint and a Groq model name.
 */
export function createGroqModel(
  config: GroqConfig & { baseUrl?: string },
  fetchImpl: FetchLike = fetch,
): ModelPort {
  return createOpenAiModel(
    {
      baseUrl: config.baseUrl ?? GROQ_BASE_URL,
      model: config.model,
      ...(config.apiKey === undefined ? {} : { apiKey: config.apiKey }),
    },
    fetchImpl,
  );
}

export type ModelEnvironment = {
  AGENT_MODEL_BASE_URL?: string;
  AGENT_MODEL_API_KEY?: string;
  AGENT_MODEL_NAME?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL_NAME?: string;
  GROQ_BASE_URL?: string;
};

function nonEmpty(value: string | undefined): string | null {
  return value === undefined || value.length === 0 ? null : value;
}

/**
 * The model is configured by the service, never by the web app. A deployment
 * without it is a supported state: the panel says so and no run executes.
 *
 * An explicit `AGENT_MODEL_*` endpoint wins; otherwise a `GROQ_API_KEY` and a
 * Groq model name run the agent on Groq's hosted endpoint.
 */
export function modelFromEnvironment(env: ModelEnvironment = process.env): ModelPort | null {
  const baseUrl = nonEmpty(env.AGENT_MODEL_BASE_URL);
  const model = nonEmpty(env.AGENT_MODEL_NAME);
  if (baseUrl !== null && model !== null) {
    return createOpenAiModel({
      baseUrl,
      model,
      ...(nonEmpty(env.AGENT_MODEL_API_KEY) === null ? {} : { apiKey: env.AGENT_MODEL_API_KEY }),
    });
  }

  const groqKey = nonEmpty(env.GROQ_API_KEY);
  const groqModel = nonEmpty(env.GROQ_MODEL_NAME);
  if (groqKey !== null && groqModel !== null) {
    return createGroqModel({
      model: groqModel,
      apiKey: groqKey,
      ...(nonEmpty(env.GROQ_BASE_URL) === null ? {} : { baseUrl: env.GROQ_BASE_URL }),
    });
  }

  return null;
}
