import { AIMessage, isToolMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { preparedCall } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel, updatePlanReply } from "../test-support/scripted-model";

import { DASHBOARD_PROMPT, runAgentTurn } from "./graph";
import type { AgentGraphDependencies } from "./graph";
import { updatePlanTool } from "./plan";
import type { AgentRunContext, ToolCall, ToolCatalog, ToolResult } from "./tools";
import { toolDefinitionOf } from "./wire";

const dashboardRun: AgentRunContext = {
  runId: "run-1",
  conversationId: "user:user-ada",
  messageId: "message-1",
  workspaceId: null,
  organizationId: "org-1",
  memberId: "member-1",
  userId: "user-ada",
};

const catalogue = ["billing_read", "doc_append", "doc_read", "workspace_create", "workspace_list"];

function toolDefinition(name: string, description: string) {
  return { type: "function" as const, function: { name, description, parameters: {} } };
}

const outputs: Record<string, unknown> = {
  workspace_create: {
    workspace: { id: "ws-new", name: "Billing revamp", status: "PLANNING" },
  },
  doc_append: { revision: "rev-2", applied: 1, blockId: "block-1" },
};

function catalog() {
  const executed: { call: ToolCall; run: AgentRunContext }[] = [];

  const port: ToolCatalog = {
    definitions: () => [
      ...catalogue.map((name) => toolDefinition(name, `${name}'s description`)),
      toolDefinitionOf(updatePlanTool),
    ],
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
): AgentGraphDependencies {
  return {
    model,
    catalog: catalog().port,
    authority: { check: () => Promise.resolve({ ok: true }) },
    checkpointer: new MemorySaver(),
    run: dashboardRun,
    ...overrides,
  };
}

function offeredNames(model: ScriptedChatModel, call = 0): string[] {
  return (model.boundTools[call] as (typeof model.boundTools)[number])
    .map((bound) => bound.function.name)
    .sort();
}

function promptOf(model: ScriptedChatModel, call = 0): string {
  const message = model.calls[call]?.messages[0];
  return typeof message?.content === "string" ? message.content : "";
}

describe("the dashboard conversation", () => {
  it("creates a workspace and then writes its document, in two calls with the id the first answered", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Billing plan", ["Plan the billing revamp"]),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "workspace_create", args: { name: "Billing revamp" } }],
      }),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-2",
            name: "doc_append",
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
        call: { id: "call-1", name: "workspace_create", args: { name: "Billing revamp" } },
        run: dashboardRun,
      },
      {
        call: {
          id: "call-2",
          name: "doc_append",
          args: {
            workspaceId: "ws-new",
            block: { kind: "heading", level: 1, text: "Billing revamp" },
          },
        },
        run: dashboardRun,
      },
    ]);

    const appended = model.calls[3]?.messages
      .filter(isToolMessage)
      .find((message) => message.tool_call_id === "call-1");
    expect(appended?.content).toContain("ws-new");
  });

  it("offers every capability on both sides of the conversation, not a slice of it", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Board plan", ["Answer the question"]),
      new AIMessage("Nothing to do."),
    ]);
    const { port } = catalog();

    await runAgentTurn(dependencies(model, { catalog: port }), "What is on my board?");

    expect(offeredNames(model, 1)).toEqual([...catalogue, "update_plan"].sort());
  });

  it("names the workspace the turn was opened in, so a tool that takes one has the id", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Rename plan", ["Rename the workspace"]),
      new AIMessage("Renamed."),
    ]);
    const { port } = catalog();

    await runAgentTurn(
      dependencies(model, { catalog: port, run: { ...dashboardRun, workspaceId: "ws-1" } }),
      "Rename this workspace.",
    );

    expect(promptOf(model, 1)).toContain("ws-1");
    expect(promptOf(model, 1)).not.toBe(DASHBOARD_PROMPT);
  });

  it("tells the dashboard conversation that a workspaceId is one it has to read or create", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Board plan", ["Answer the question"]),
      new AIMessage("Here is the board."),
    ]);
    const { port } = catalog();

    await runAgentTurn(dependencies(model, { catalog: port }), "What is on my board?");

    expect(promptOf(model, 1)).toContain(DASHBOARD_PROMPT);
    expect(promptOf(model, 1)).toContain("workspaceId");
  });

  it("asks which workspace the person means before changing anything workspace-related", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Rename plan", ["Ask which workspace"]),
      new AIMessage("Which workspace should I change?"),
    ]);
    const { port } = catalog();

    await runAgentTurn(dependencies(model, { catalog: port }), "Rename it.");

    expect(promptOf(model, 1)).toContain("ask which workspace");
  });
});
