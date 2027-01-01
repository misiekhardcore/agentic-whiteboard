import { AIMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import type { HelpSearchPort } from "@v2/capabilities";
import { afterEach, describe, expect, it } from "vitest";

import { createAgentServer } from "../server";
import { aRun, memoryAgentStore } from "../test-support/memory-agent-store";
import { ScriptedChatModel, updatePlanReply } from "../test-support/scripted-model";

const servers: { close: (callback: (error?: Error) => void) => void }[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

describe("the help search in the agent service", () => {
  it("reaches the help port through the catalog and gives passages back to the model", async () => {
    const queries: string[] = [];
    const help: HelpSearchPort = {
      search: ({ query }) => {
        queries.push(query);
        return Promise.resolve([
          {
            id: "11111111-1111-4111-8111-111111111111",
            title: "Credits",
            content: "A credit is a thousand tokens of agent work.",
            url: "/help/credits#what-a-credit-is",
            score: 0.91,
          },
        ]);
      },
    };
    const memory = memoryAgentStore();
    memory.addRun(aRun({ conversationId: "conversation-1", messageId: "message-1" }));
    const model = new ScriptedChatModel([
      updatePlanReply("Help plan", ["Search the help pages"]),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "help_search", args: { query: "What is a credit?" } }],
      }),
      new AIMessage(
        "A credit is a thousand tokens.\n\nFrom: Credits (/help/credits#what-a-credit-is)",
      ),
    ]);

    const server = createAgentServer({
      secret: "test-secret",
      store: memory.store,
      model,
      checkpointer: new MemorySaver(),
      help,
      heartbeatIntervalMs: 60_000,
    });
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("The test server did not bind a TCP port");
    }

    const response = await fetch(`http://127.0.0.1:${address.port}/turns`, {
      method: "POST",
      headers: {
        authorization: "Bearer test-secret",
        "content-type": "application/json",
      },
      body: JSON.stringify({ runId: "run-1", text: "What is a credit?" }),
    });
    await response.text();

    expect(queries).toEqual(["What is a credit?"]);
    expect(model.calls).toHaveLength(3);
    const toolMessages =
      model.calls[2]?.messages.filter((message) => message.getType() === "tool") ?? [];
    const toolMessage = toolMessages.at(-1);
    expect(JSON.stringify(toolMessage?.content)).toContain("/help/credits#what-a-credit-is");
    expect(JSON.stringify(toolMessage?.content)).toContain("A credit is a thousand tokens");
  });
});
