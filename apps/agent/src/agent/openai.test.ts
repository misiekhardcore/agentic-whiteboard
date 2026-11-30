import { describe, expect, it } from "vitest";

import type { ChatMessage, ModelEvent } from "./graph";
import { createOpenAiModel, toProviderMessages } from "./openai";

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
