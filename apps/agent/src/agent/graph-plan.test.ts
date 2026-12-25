import { AIMessage, HumanMessage, isToolMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { preparedCall } from "@v2/capabilities";
import type { UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel, updatePlanReply } from "../test-support/scripted-model";

import {
  createAgentGraph,
  readCheckpoint,
  readPlanState,
  runAgentTurn,
  streamAgentTurn,
} from "./graph";
import type { AgentGraphDependencies, AuthorityVerdict } from "./graph";
import { updatePlanTool } from "./plan";
import type { AgentRunContext, ToolCall, ToolCatalog, ToolResult } from "./tools";
import { toolDefinitionOf } from "./wire";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "conversation-1",
  messageId: "message-1",
  workspaceId: "ws-1",
  organizationId: "org-1",
  memberId: "member-1",
  userId: "user-ada",
};

function catalog(result: ToolResult = { ok: true, output: { revision: "rev-1" } }) {
  const executed: { call: ToolCall; run: AgentRunContext }[] = [];

  const port: ToolCatalog = {
    definitions: () => [
      {
        type: "function" as const,
        function: {
          name: "doc_read",
          description: "Read the document.",
          parameters: { type: "object", properties: {} },
        },
      },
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
          description: "Read the document.",
          approval: null,
        },
      }),
    execute: (prepared, context) => {
      executed.push({
        call: { id: prepared.toolCallId, name: prepared.name, args: prepared.args },
        run: context,
      });
      return Promise.resolve(result);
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
    run,
    ...overrides,
  };
}

async function streamedTurn(deps: AgentGraphDependencies, text: string) {
  const turn = await streamAgentTurn(deps, text);
  const reader = turn.stream.getReader();
  const chunks: UIMessageChunk[] = [];
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    chunks.push(next.value);
  }
  return { chunks, settled: await turn.result };
}

function docReadReply(id: string): AIMessage {
  return new AIMessage({
    content: "",
    tool_calls: [{ id, name: "doc_read", args: { workspaceId: "ws-1" } }],
  });
}

describe("the plan tool", () => {
  it("plans, runs tools and updates step statuses before the final answer", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply(
        "Billing plan",
        [
          { title: "Read the document", status: "running" },
          { title: "Read it again", status: "pending" },
        ],
        { content: "Planning the work.", reasoning: "I should split this in two." },
      ),
      docReadReply("call-1"),
      updatePlanReply("Billing plan", [
        { title: "Read the document", status: "done" },
        { title: "Read it again", status: "running" },
      ]),
      docReadReply("call-2"),
      updatePlanReply("Billing plan", [
        { title: "Read the document", status: "done" },
        { title: "Read it again", status: "done" },
      ]),
      new AIMessage("I read the document twice and it says rev-1."),
    ]);
    const { port, executed } = catalog();
    const deps = dependencies(model, { catalog: port });

    const { chunks, settled } = await streamedTurn(deps, "Read the document twice.");

    expect(settled).toEqual({ ok: true, outcome: { status: "idle" } });
    expect(executed.map((entry) => entry.call.id)).toEqual(["call-1", "call-2"]);

    const transcript = await readCheckpoint(deps);
    expect(transcript.map((message) => message.getType())).toEqual([
      "human",
      "ai",
      "tool",
      "ai",
      "tool",
      "ai",
      "tool",
      "ai",
      "tool",
      "ai",
      "tool",
      "ai",
    ]);
    const tools = transcript.filter(isToolMessage);
    expect(tools.map((message) => message.name)).toEqual([
      "update_plan",
      "doc_read",
      "update_plan",
      "doc_read",
      "update_plan",
    ]);
    expect(tools.every((message) => message.status === "success")).toBe(true);

    const finalPlan = {
      title: "Billing plan",
      steps: [
        { title: "Read the document", status: "done" },
        { title: "Read it again", status: "done" },
      ],
    };
    expect(await readPlanState(deps)).toEqual(finalPlan);
    expect(transcript.at(-1)?.additional_kwargs.plan).toEqual(finalPlan);

    const streamed = JSON.stringify(chunks);
    expect(streamed).toContain("I read the document twice and it says rev-1.");
    expect(streamed).toContain("update_plan");

    type PlanChunk = { type: "data-plan"; data: unknown };
    const isPlanChunk = (chunk: UIMessageChunk): chunk is UIMessageChunk & PlanChunk =>
      chunk.type === "data-plan";
    const plans = chunks.filter(isPlanChunk);
    expect(plans.map((chunk) => chunk.data)).toEqual(
      expect.arrayContaining([
        {
          title: "Billing plan",
          steps: [
            { title: "Read the document", status: "running" },
            { title: "Read it again", status: "pending" },
          ],
        },
        {
          title: "Billing plan",
          steps: [
            { title: "Read the document", status: "done" },
            { title: "Read it again", status: "running" },
          ],
        },
      ]),
    );
    expect(plans.at(-1)?.data).toEqual({
      title: "Billing plan",
      steps: [
        { title: "Read the document", status: "done" },
        { title: "Read it again", status: "done" },
      ],
    });
  });

  it("shows the plan call and its result to the model as normal tool messages", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Billing plan", [
        { title: "Read the document", status: "running" },
        { title: "Read it again", status: "pending" },
      ]),
      new AIMessage("Here is the answer."),
    ]);

    await runAgentTurn(dependencies(model), "Read it.");

    expect(model.calls).toHaveLength(2);

    const secondCall = model.calls[1];
    if (secondCall === undefined) {
      throw new Error("The model did not make a second call.");
    }

    const history = secondCall.messages;
    const result = history.find(isToolMessage);
    expect(result?.name).toBe("update_plan");
    expect(result?.content).toContain("Billing plan");
    expect(result?.content).toContain("Read the document");
  });

  it("answers a short request without a plan", async () => {
    const model = new ScriptedChatModel([new AIMessage("Here is the direct answer.")]);
    const deps = dependencies(model);

    const outcome = await runAgentTurn(deps, "Say hello.");

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(1);
    expect((await readCheckpoint(deps)).map((message) => message.getType())).toEqual([
      "human",
      "ai",
    ]);
    expect(await readPlanState(deps)).toBeNull();
    const turn = await streamAgentTurn(
      dependencies(new ScriptedChatModel([new AIMessage("Here is the direct answer.")])),
      "Say hello again.",
    );
    const reader = turn.stream.getReader();
    const chunks: UIMessageChunk[] = [];
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      chunks.push(next.value);
    }
    expect(chunks.filter((chunk) => chunk.type === "data-plan")).toEqual([]);
  });

  it("rejects a plan with more than one running step and keeps the prior plan", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Old plan", [{ title: "Old step", status: "running" }]),
      updatePlanReply("Bad plan", [
        { title: "First", status: "running" },
        { title: "Second", status: "running" },
      ]),
      new AIMessage("The plan call failed, so I answered directly."),
    ]);
    const deps = dependencies(model);

    const outcome = await runAgentTurn(deps, "Read it.");

    expect(outcome).toEqual({ status: "idle" });
    const tool = (await readCheckpoint(deps)).filter(isToolMessage)[1];
    expect(tool?.name).toBe("update_plan");
    expect(tool?.status).toBe("error");
    expect(tool?.content).toContain("at most one running step");
    expect(await readPlanState(deps)).toEqual({
      title: "Old plan",
      steps: [{ title: "Old step", status: "running" }],
    });
  });

  it("rejects an update_plan call with missing fields", async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [{ id: "plan-1", name: "update_plan", args: { title: "Only a title" } }],
      }),
      new AIMessage("Done."),
    ]);
    const deps = dependencies(model);

    const outcome = await runAgentTurn(deps, "Do it.");

    expect(outcome).toEqual({ status: "idle" });
    const tool = (await readCheckpoint(deps)).filter(isToolMessage)[0];
    expect(tool?.status).toBe("error");
    expect(tool?.content).toContain("update_plan needs");
    expect(await readPlanState(deps)).toBeNull();
  });

  it("resets the plan for a new prompt", async () => {
    const checkpointer = new MemorySaver();
    const first = new ScriptedChatModel([
      updatePlanReply("First plan", ["Old step"]),
      new AIMessage("First answer."),
    ]);
    await runAgentTurn(dependencies(first, { checkpointer }), "First request.");

    const second = new ScriptedChatModel([
      updatePlanReply("Second plan", [{ title: "New step", status: "running" }]),
      new AIMessage("Second answer."),
    ]);
    const secondDeps = dependencies(second, {
      checkpointer,
      run: { ...run, messageId: "message-2" },
    });
    const outcome = await runAgentTurn(secondDeps, "Second request.");

    expect(outcome).toEqual({ status: "idle" });
    expect(await readPlanState(secondDeps)).toEqual({
      title: "Second plan",
      steps: [{ title: "New step", status: "running" }],
    });
  });

  it("leaves the reply of a later turn without a plan snapshot", async () => {
    const checkpointer = new MemorySaver();
    const first = new ScriptedChatModel([
      updatePlanReply("First plan", ["Old step"]),
      new AIMessage("First answer."),
    ]);
    await runAgentTurn(dependencies(first, { checkpointer }), "First request.");

    const second = new ScriptedChatModel([new AIMessage("Second answer.")]);
    const secondDeps = dependencies(second, {
      checkpointer,
      run: { ...run, messageId: "message-2" },
    });
    await runAgentTurn(secondDeps, "Second request.");

    const transcript = await readCheckpoint(secondDeps);
    expect(transcript.at(-1)?.content).toBe("Second answer.");
    expect(transcript.at(-1)?.additional_kwargs.plan).toBeUndefined();
  });

  it("resets the plan on a retry without adding another prompt", async () => {
    const model = new ScriptedChatModel([
      updatePlanReply("Retry plan", ["New step"]),
      new AIMessage("Retried answer."),
    ]);
    const deps = dependencies(model);
    await createAgentGraph(deps).updateState(
      { configurable: { thread_id: run.conversationId } },
      {
        messages: [new HumanMessage({ id: run.messageId, content: "Retry me." })],
        outcome: null,
        plan: { title: "Old plan", steps: [{ title: "Old step", status: "done" }] },
      },
    );

    const outcome = await runAgentTurn(deps, "Retry me.", { retry: true });

    expect(outcome).toEqual({ status: "idle" });
    const transcript = await readCheckpoint(deps);
    expect(transcript.filter((message) => message.getType() === "human")).toHaveLength(1);
    expect(await readPlanState(deps)).toEqual({
      title: "Retry plan",
      steps: [{ title: "New step", status: "pending" }],
    });
  });

  it("stops before any model call when authority is lost", async () => {
    const model = new ScriptedChatModel([new AIMessage("Never reached.")]);
    let checks = 0;
    const authority = {
      check: () => {
        checks += 1;
        return Promise.resolve<AuthorityVerdict>({
          ok: false,
          status: "aborted",
          reason: "membership-removed",
        });
      },
    };

    const outcome = await runAgentTurn(dependencies(model, { authority }), "Read it.");

    expect(outcome).toEqual({ status: "aborted", reason: "membership-removed" });
    expect(checks).toBe(1);
    expect(model.calls).toHaveLength(0);
  });

  it("records usage for each model call", async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "plan-1",
            name: "update_plan",
            args: { title: "Plan", steps: [{ title: "Step", status: "running" }] },
          },
        ],
        usage_metadata: { input_tokens: 10, output_tokens: 2, total_tokens: 12 },
      }),
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-1", name: "doc_read", args: { workspaceId: "ws-1" } }],
        usage_metadata: { input_tokens: 20, output_tokens: 3, total_tokens: 23 },
      }),
      new AIMessage({
        content: "Final answer.",
        usage_metadata: { input_tokens: 8, output_tokens: 4, total_tokens: 12 },
      }),
    ]);
    const usages: { inputTokens: number; outputTokens: number }[] = [];
    const statuses: string[] = [];

    const outcome = await runAgentTurn(
      dependencies(model, {
        onUsage: (usage) => usages.push(usage),
        onModelCall: (call) => statuses.push(call.status),
      }),
      "Do it.",
    );

    expect(outcome).toEqual({ status: "idle" });
    expect(usages).toEqual([
      { inputTokens: 10, outputTokens: 2 },
      { inputTokens: 20, outputTokens: 3 },
      { inputTokens: 8, outputTokens: 4 },
    ]);
    expect(statuses).toEqual(["success", "success", "success"]);
  });

  it("ends a runaway tool loop as step-budget-exhausted", { timeout: 30_000 }, async () => {
    const replies: AIMessage[] = [updatePlanReply("Loop", ["Step 0"])];
    for (let index = 0; index < 600; index += 1) {
      replies.push(docReadReply(`call-${index}`));
    }
    const model = new ScriptedChatModel(replies);

    const outcome = await runAgentTurn(dependencies(model), "Loop forever.");

    expect(outcome).toEqual({ status: "failed", reason: "step-budget-exhausted" });
  });
});
