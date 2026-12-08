import { AIMessage, type BaseMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { AGENT_ANSWERS } from "@v2/capabilities";
import type { UIMessageChunk } from "ai";
import { tool } from "langchain/tools";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ScriptedChatModel } from "../test-support/scripted-model";

import { parseClassification, runAgentTurn } from "./graph";
import type { AgentGraphDependencies } from "./graph";
import type { AgentRunContext, ToolCall, ToolCatalog, ToolResult } from "./tools";

const dashboardRun: AgentRunContext = {
  runId: "run-1",
  conversationId: "dashboard:user:user-ada",
  messageId: "message-1",
  workspaceId: null,
  accountId: "account-1",
  requestedByUserId: "user-ada",
};

const accountTools = [
  "billing.read",
  "billing.checkout",
  "billing.portal",
  "organization.read",
  "organization.create",
  "member.invite",
  "member.remove",
  "member.changeRole",
];

const allTools = [
  "workspace.createFromPlan",
  "workspace.list",
  "workspace.read",
  "doc.read",
  ...accountTools,
];

function catalog(toolNames: readonly string[] = allTools) {
  const prepared: ToolCall[] = [];
  const executed: ToolCall[] = [];

  const port: ToolCatalog = {
    definitions: () =>
      toolNames.map((name) =>
        tool({ name, description: `${name}'s description`, schema: z.object({}) }),
      ),
    prepare: (call) => {
      prepared.push(call);
      return Promise.resolve({
        kind: "ready" as const,
        prepared: {
          toolCallId: call.id,
          name: call.name,
          args: call.args as Record<string, unknown>,
          call: {
            authorize: () => Promise.resolve(undefined),
            invoke: () => Promise.resolve({ ok: true }),
          },
          description: `${call.name}'s description`,
          approval: null,
        },
      });
    },
    execute: (call) => {
      executed.push({
        id: call.toolCallId,
        name: call.name,
        args: call.args,
      });

      return Promise.resolve({
        ok: true,
        output: { workspace: { id: "ws-new", name: "Billing revamp", status: "PLANNING" } },
      } satisfies ToolResult);
    },
    commit: () => Promise.reject(new Error("commit was not expected")),
  };

  return { port, prepared, executed };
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
    newId: (() => {
      let index = 0;
      return () => `id-${(index += 1)}`;
    })(),
    ...overrides,
    emitted,
  };
}

function lastHuman(messages: readonly BaseMessage[]): string {
  const message = messages.at(-1);
  return typeof message?.content === "string" ? message.content : "";
}

function offeredNames(model: ScriptedChatModel, call = 0): string[] {
  return model.boundTools[call]!.map((bound) => bound.name).sort();
}

describe("the dashboard conversation's classify and dispatch", () => {
  it("classifies a described project, routes to the workspace specialist, and creates it through the capability", async () => {
    const model = new ScriptedChatModel([
      new AIMessage('{"intent":"workspace"}'),
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-1",
            name: "workspace.createFromPlan",
            args: {
              name: "Billing revamp",
              outline: [{ kind: "heading", level: 1, text: "Billing revamp" }],
            },
          },
        ],
      }),
      new AIMessage("Created the workspace."),
    ]);
    const { port, executed } = catalog();
    const deps = dependencies(model, { catalog: port });

    const outcome = await runAgentTurn(deps, "Plan a billing revamp with a launch outline.");

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(3);
    expect(lastHuman(model.calls[0]!.messages)).toBe(
      "Plan a billing revamp with a launch outline.",
    );
    expect(offeredNames(model)).toEqual(["workspace.createFromPlan", "workspace.list"]);
    expect(offeredNames(model, 1)).toEqual(["workspace.createFromPlan", "workspace.list"]);
    expect(executed.map((call) => call.name)).toEqual(["workspace.createFromPlan"]);
    expect(deps.emitted).toContainEqual({
      type: "tool-output-available",
      toolCallId: "call-1",
      output: { workspace: { id: "ws-new", name: "Billing revamp", status: "PLANNING" } },
    });
  });

  it("routes an in-scope request to its specialist rather than the plan path, with only that specialist's tools", async () => {
    const model = new ScriptedChatModel([
      new AIMessage('{"intent":"content"}'),
      new AIMessage("That document is in the billing revamp workspace."),
    ]);
    const { port } = catalog();
    const deps = dependencies(model, { catalog: port });

    await runAgentTurn(deps, "What is in my document?");

    expect(offeredNames(model)).toEqual(["workspace.list"]);
  });

  it("answers an account request with that capability's own words, and never attempts the call", async () => {
    const model = new ScriptedChatModel([
      new AIMessage('{"intent":"account","capability":"member.invite"}'),
    ]);
    const { port, prepared, executed } = catalog();
    const deps = dependencies(model, { catalog: port });

    const outcome = await runAgentTurn(deps, "Invite Dana to the team");

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(1);
    expect(prepared).toEqual([]);
    expect(executed).toEqual([]);

    const answer = deps.emitted
      .filter((chunk) => chunk.type === "text-delta")
      .map((chunk) => (chunk as { delta?: unknown }).delta)
      .join("");

    expect(answer).toBe(AGENT_ANSWERS["member.invite"]);
    expect(answer).toContain("Settings → Organization");
    expect(answer).toContain("/dashboard/organization");
  });

  it("refuses a tool the request's specialist does not own, without preparing it", async () => {
    const model = new ScriptedChatModel([
      new AIMessage('{"intent":"workspace"}'),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "doc.read", args: {} }],
      }),
      new AIMessage("I cannot read a document without a workspace."),
    ]);
    const { port, prepared, executed } = catalog();
    const deps = dependencies(model, { catalog: port });

    const outcome = await runAgentTurn(deps, "Plan a billing revamp.");

    expect(outcome).toEqual({ status: "idle" });
    expect(prepared).toEqual([]);
    expect(executed).toEqual([]);
    const refusal = deps.emitted.find(
      (chunk) => chunk.type === "tool-output-available" && chunk.toolCallId === "call-1",
    ) as { output?: { ok?: boolean; code?: string; error?: string } } | undefined;

    expect(refusal?.output?.ok).toBe(false);
    expect(refusal?.output?.code).toBe("forbidden");
    expect(refusal?.output?.error).toContain("not one of this request's tools");
  });

  it("classifies a workspace run and binds only its target's tools", async () => {
    const model = new ScriptedChatModel([
      new AIMessage('{"intent":"content"}'),
      new AIMessage("Here is the document."),
    ]);
    const { port } = catalog();
    const deps = dependencies(model, {
      catalog: port,
      run: { ...dashboardRun, workspaceId: "ws-1" },
    });

    await runAgentTurn(deps, "Summarise this document.");

    expect(model.calls).toHaveLength(2);
    expect(offeredNames(model)).toEqual(["doc.read", "workspace.read"]);
  });

  it("binds the workspace target's tools on a workspace run, not the document's", async () => {
    const model = new ScriptedChatModel([
      new AIMessage('{"intent":"workspace"}'),
      new AIMessage("Renamed."),
    ]);
    const { port } = catalog();
    const deps = dependencies(model, {
      catalog: port,
      run: { ...dashboardRun, workspaceId: "ws-1" },
    });

    await runAgentTurn(deps, "Rename this workspace.");

    expect(offeredNames(model)).toEqual([
      "doc.read",
      "workspace.createFromPlan",
      "workspace.list",
      "workspace.read",
    ]);
  });

  it("answers an account request in a workspace run without binding a tool", async () => {
    const model = new ScriptedChatModel([
      new AIMessage('{"intent":"account","capability":"member.invite"}'),
    ]);
    const { port, prepared } = catalog();

    const outcome = await runAgentTurn(
      dependencies(model, { catalog: port, run: { ...dashboardRun, workspaceId: "ws-1" } }),
      "Invite Dana to the team",
    );

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(1);
    expect(prepared).toEqual([]);
  });

  it("falls back to the workspace specialist when the classifier's answer is unreadable", () => {
    expect(parseClassification("I think this is about billing.")).toEqual({ intent: "workspace" });
    expect(parseClassification('{"intent":"account","capability":"member.invite"}')).toEqual({
      intent: "account",
      capability: "member.invite",
    });
    expect(parseClassification('{"intent":"account","capability":"chat.thread"}')).toEqual({
      intent: "workspace",
    });
    expect(parseClassification('{"intent":"nonsense"}')).toEqual({ intent: "workspace" });
    expect(
      parseClassification("I think this is about the document.", { intent: "content" }),
    ).toEqual({ intent: "content" });
    expect(
      parseClassification('{"intent":"account","capability":"chat.thread"}', { intent: "content" }),
    ).toEqual({ intent: "content" });
  });
});
