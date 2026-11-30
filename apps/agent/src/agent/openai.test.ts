import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatMessage, ModelEvent } from "./graph";
import {
  createGroqModel,
  createOpenAiModel,
  modelFromEnvironment,
  toProviderMessages,
} from "./openai";

describe("the provider dialect", () => {
  it("maps the checkpoint's messages onto chat completions without losing tool results", () => {
    const messages: ChatMessage[] = [
      { role: "user", id: "message-1", text: "What is in the document?" },
      {
        role: "assistant",
        id: "assistant-1",
        text: "",
        toolCalls: [{ id: "call-1", name: "doc.read", input: { workspaceId: "ws-1" } }],
      },
      {
        role: "tool",
        toolCallId: "call-1",
        name: "doc.read",
        ok: true,
        output: { blocks: [] },
      },
    ];

    expect(toProviderMessages(messages)).toEqual([
      { role: "user", content: "What is in the document?" },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call-1",
            type: "function",
            function: { name: "doc.read", arguments: '{"workspaceId":"ws-1"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call-1", content: '{"blocks":[]}' },
    ]);
  });

  it("turns a provider stream into text deltas and one complete tool call", async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"lo"}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","type":"function","function":{"name":"doc.read","arguments":"{\\"workspaceId\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"ws-1\\"}"}}]}}]}\n\n',
      "data: [DONE]\n\n",
    ];
    const fetchImpl = () =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
              controller.close();
            },
          }),
          { status: 200, headers: { "content-type": "text/event-stream" } },
        ),
      );

    const model = createOpenAiModel(
      { baseUrl: "http://model.test/v1", model: "test-model", apiKey: "key" },
      fetchImpl,
    );

    const events: ModelEvent[] = [];
    for await (const event of model.stream({
      messages: [{ role: "user", id: "message-1", text: "Read it." }],
      tools: [{ name: "doc.read", description: "Read.", parameters: { type: "object" } }],
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      { type: "text-delta", delta: "Hel" },
      { type: "text-delta", delta: "lo" },
      {
        type: "tool-call",
        call: { id: "call-1", name: "doc.read", input: { workspaceId: "ws-1" } },
      },
      { type: "done" },
    ]);
  });

  it("reports a provider failure instead of streaming an empty reply", async () => {
    const model = createOpenAiModel(
      { baseUrl: "http://model.test/v1", model: "test-model", apiKey: "key" },
      () => Promise.resolve(new Response("no", { status: 500 })),
    );

    const stream = model.stream({ messages: [], tools: [] });

    await expect(stream[Symbol.asyncIterator]().next()).rejects.toThrow("500");
  });
});

describe("the model configuration", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a deployment with no model configured as a supported state", () => {
    expect(modelFromEnvironment({})).toBeNull();
  });

  it("sends the Groq key and model name through the OpenAI-compatible request", async () => {
    let seen: RequestInit | undefined;
    const fetchImpl = (_url: string, init: RequestInit) => {
      seen = init;
      return Promise.resolve(new Response("no", { status: 500 }));
    };

    const model = createGroqModel(
      { model: "llama-3.3-70b-versatile", apiKey: "gsk-key" },
      fetchImpl,
    );

    await expect(
      model.stream({ messages: [], tools: [] })[Symbol.asyncIterator]().next(),
    ).rejects.toThrow("500");

    const headers = seen?.headers as Record<string, string>;
    const body = JSON.parse(seen?.body as string) as { model: string };
    expect(headers.authorization).toBe("Bearer gsk-key");
    expect(body.model).toBe("llama-3.3-70b-versatile");
  });

  it("runs the agent on Groq's endpoint when only a Groq key and model are set", async () => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      requests.push(url);
      return Promise.resolve(new Response("no", { status: 500 }));
    });

    const model = modelFromEnvironment({
      GROQ_API_KEY: "gsk-key",
      GROQ_MODEL_NAME: "llama-3.3-70b-versatile",
    });
    expect(model).not.toBeNull();

    await expect(
      model!.stream({ messages: [], tools: [] })[Symbol.asyncIterator]().next(),
    ).rejects.toThrow("500");
    expect(requests).toEqual(["https://api.groq.com/openai/v1/chat/completions"]);
  });

  it("prefers an explicit OpenAI-compatible endpoint over Groq", async () => {
    const requests: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      requests.push(url);
      return Promise.resolve(new Response("no", { status: 500 }));
    });

    const model = modelFromEnvironment({
      AGENT_MODEL_BASE_URL: "https://model.test/v1",
      AGENT_MODEL_NAME: "test-model",
      AGENT_MODEL_API_KEY: "key",
      GROQ_API_KEY: "gsk-key",
      GROQ_MODEL_NAME: "llama-3.3-70b-versatile",
    });

    await expect(
      model!.stream({ messages: [], tools: [] })[Symbol.asyncIterator]().next(),
    ).rejects.toThrow("500");
    expect(requests).toEqual(["https://model.test/v1/chat/completions"]);
  });
});
