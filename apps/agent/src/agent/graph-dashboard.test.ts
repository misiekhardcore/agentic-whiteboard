import { AIMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { preparedCall } from "@v2/capabilities";
import type { UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel } from "../test-support/scripted-model";

import { DASHBOARD_PROMPT, runAgentTurn } from "./graph";
import type { AgentGraphDependencies } from "./graph";
import type { AgentRunContext, ToolCall, ToolCatalog, ToolResult } from "./tools";

const dashboardRun: AgentRunContext = {
  runId: "run-1",
  conversationId: "user:user-ada",
  messageId: "message-1",
  workspaceId: null,
  accountId: "account-1",
  requestedByUserId: "user-ada",
};

const catalogue = ["billing.read", "doc.append", "doc.read", "workspace.create", "workspace.list"];

function toolDefinition(name: string, description: string) {
  return { type: "function" as const, function: { name, description, parameters: {} } };
}

const outputs: Record<string, unknown> = {
  "workspace.create": {
    workspace: { id: "ws-new", name: "Billing revamp", status: "PLANNING" },
  },
  "doc.append": { revision: "rev-2", applied: 1, blockId: "block-1" },
};

function catalog() {
  const executed: { call: ToolCall; run: AgentRunContext }[] = [];

  const port: ToolCatalog = {
    definitions: () => catalogue.map((name) => toolDefinition(name, `${name}'s description`)),
    prepare: (call) =>
      Promise.resolve({
        kind: "ready" as const,
        prepared: {
          toolCallId: call.id,
          name: call.name,
          args: call.args as Record<string, unknown>,
          authorization: preparedCall(call.args, undefined),
          call: {
            authorize: () => Promise.resolve(preparedCall(call.args, undefined)),
            invoke: () => Promise.resolve({ ok: true }),
          },
          description: `${call.name}'s description`,
          approval: null,
        },
      }),
    execute: (prepared, run) => {
      executed.push({
        call: { id: prepared.toolCallId, name: prepared.name, args: prepared.args },
        run,
      });

      return Promise.resolve({ ok: true, output: outputs[prepared.name] } satisfies ToolResult);
    },
    availability: () => Promise.resolve({ available: true }),
    commit: () => Promise.reject(new Error("commit was not expected")),
  };

  return { port, executed };
}

function dependencies(
  model: ScriptedChatModel,
  overrides: Partial<AgentGraphDependencies> = {},
): AgentGraphDependencies & { emitted: UIMessageChunk[] } {
  const emitted: UIMessageChunk[] = [];

  return {
    model,
    catalog: catalog().port,
    authority: { check: () => Promise.resolve({ ok: true }) },
    checkpointer: new MemorySaver(),
    run: dashboardRun,
    emit: (chunk) => emitted.push(chunk),
    ...overrides,
    emitted,
  };
}

function offeredNames(model: ScriptedChatModel, call = 0): string[] {
  return model.boundTools[call]!.map((bound) => bound.function.name).sort();
}

function promptOf(model: ScriptedChatModel, call = 0): string {
  const message = model.calls[call]?.messages[0];
  return typeof message?.content === "string" ? message.content : "";
}

describe("the dashboard conversation", () => {
  it("creates a workspace and then writes its document, in two calls with the id the first answered", async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "workspace.create", args: { name: "Billing revamp" } }],
      }),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-2",
            name: "doc.append",
            args: {
              workspaceId: "ws-new",
              block: { kind: "heading", level: 1, text: "Billing revamp" },
            },
          },
        ],
      }),
      new AIMessage("Created the workspace with its heading."),
    ]);
    const { port, executed } = catalog();
    const deps = dependencies(model, { catalog: port });

    const outcome = await runAgentTurn(deps, "Plan a billing revamp.");

    expect(outcome).toEqual({ status: "idle" });
    expect(executed).toEqual([
      {
        call: { id: "call-1", name: "workspace.create", args: { name: "Billing revamp" } },
        run: dashboardRun,
      },
      {
        call: {
          id: "call-2",
          name: "doc.append",
          args: {
            workspaceId: "ws-new",
            block: { kind: "heading", level: 1, text: "Billing revamp" },
          },
        },
        run: dashboardRun,
      },
    ]);

    const appended = model.calls[2]?.messages.find((message) => message.getType() === "tool");
    expect(appended?.content).toContain("ws-new");
  });

  it("offers every capability on both sides of the conversation, not a slice of it", async () => {
    const model = new ScriptedChatModel([new AIMessage("Nothing to do.")]);
    const { port } = catalog();

    await runAgentTurn(dependencies(model, { catalog: port }), "What is on my board?");

    expect(offeredNames(model)).toEqual(catalogue);
  });

  it("names the workspace the turn was opened in, so a tool that takes one has the id", async () => {
    const model = new ScriptedChatModel([new AIMessage("Renamed.")]);
    const { port } = catalog();

    await runAgentTurn(
      dependencies(model, { catalog: port, run: { ...dashboardRun, workspaceId: "ws-1" } }),
      "Rename this workspace.",
    );

    expect(promptOf(model)).toContain("ws-1");
    expect(promptOf(model)).not.toBe(DASHBOARD_PROMPT);
  });

  it("tells the dashboard conversation that a workspaceId is one it has to read or create", async () => {
    const model = new ScriptedChatModel([new AIMessage("Here is the board.")]);
    const { port } = catalog();

    await runAgentTurn(dependencies(model, { catalog: port }), "What is on my board?");

    expect(promptOf(model)).toBe(DASHBOARD_PROMPT);
    expect(promptOf(model)).toContain("workspaceId");
  });

  it("asks which workspace the person means before changing anything workspace-related", async () => {
    const model = new ScriptedChatModel([new AIMessage("Which workspace should I change?")]);
    const { port } = catalog();

    await runAgentTurn(dependencies(model, { catalog: port }), "Rename it.");

    expect(promptOf(model)).toContain("ask which workspace");
  });
});
