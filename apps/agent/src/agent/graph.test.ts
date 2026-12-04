import { AIMessage, HumanMessage, isToolMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import type { AgentApproval, ApprovalStatus, DocProjection, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import type { UIMessageChunk } from "ai";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel } from "../test-support/scripted-model";

import type { ApprovalStore } from "./approvals";
import { readCheckpoint, resumeAgentTurn, runAgentTurn } from "./graph";
import type { AgentGraphDependencies, AuthorityVerdict } from "./graph";
import { createToolCatalog } from "./tools";
import type { AgentRunContext } from "./tools";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "conversation-1",
  messageId: "message-1",
  workspaceId: "ws-1",
  accountId: "account-1",
  requestedByUserId: "user-ada",
};

const brief: DocProjection = {
  blocks: [{ id: "block-1", kind: "paragraph", level: null, text: "Hello", updatedBy: null }],
};

/** A tool result's content as the text the model reads. */
function textOf(content: unknown): string {
  return typeof content === "string" ? content : JSON.stringify(content);
}

function workspaces() {
  let record = {
    id: "ws-1",
    name: "Product brief",
    accountId: "account-1",
    docRoomId: "doc-1",
    archived: false,
  };
  const archivals: { id: string; archived: boolean; actorUserId: string | null }[] = [];

  return {
    archivals,
    archived: () => record.archived,
    port: {
      findById: (id: string) => Promise.resolve(id === record.id ? record : null),
      listForAccount: () => Promise.resolve([]),
      create: () => Promise.reject(new Error("not expected")),
      setArchived: (input: { id: string; archived: boolean; actorUserId: string | null }) => {
        archivals.push(input);
        record = { ...record, archived: input.archived };
        return Promise.resolve();
      },
    },
  };
}

function approvalStore() {
  const rows = new Map<string, AgentApproval>();

  const store: ApprovalStore = {
    park: (input) => {
      const id = `approval-${rows.size + 1}`;
      const row: AgentApproval = {
        id,
        runId: input.run.runId,
        conversationId: input.run.conversationId,
        toolCallId: input.toolCallId,
        capability: input.capability,
        approval: input.approval,
        input: input.args,
        card: input.card,
        status: "pending",
        requestedByUserId: input.run.requestedByUserId,
        decidedByUserId: null,
        note: null,
        createdAt: new Date("2026-11-30T12:00:00.000Z"),
        expiresAt: new Date("2027-12-01T12:00:00.000Z"),
        decidedAt: null,
      };
      rows.set(id, row);
      return Promise.resolve(row);
    },
    get: (id) => Promise.resolve(rows.get(id) ?? null),
  };

  return {
    store,
    rows,
    decide(status: ApprovalStatus, decidedByUserId = "user-ada") {
      const row = [...rows.values()].at(-1);
      if (row === undefined) throw new Error("no approval was parked");
      rows.set(row.id, { ...row, status, decidedByUserId, decidedAt: new Date() });
      return row.id;
    },
  };
}

function scriptedAuthority() {
  let verdict: AuthorityVerdict = { ok: true };
  let checks = 0;

  return {
    authority: {
      check: () => {
        checks += 1;
        return Promise.resolve(verdict);
      },
    },
    refuse(answer: AuthorityVerdict) {
      verdict = answer;
    },
    checks: () => checks,
  };
}

function dependencies(
  model: ScriptedChatModel,
  overrides: Partial<AgentGraphDependencies> = {},
): AgentGraphDependencies & { emitted: UIMessageChunk[] } {
  const emitted: UIMessageChunk[] = [];
  const workspacePort = workspaces();
  const rooms: RoomOwnerPort = createInMemoryRoomOwner({
    rooms: [{ room: { kind: "doc", id: "doc-1", accountId: "account-1" }, content: brief }],
  });
  const approvals = approvalStore();

  return {
    model,
    catalog: createToolCatalog({ workspaces: workspacePort.port, rooms }),
    authority: scriptedAuthority().authority,
    checkpointer: new MemorySaver(),
    approvals: approvals.store,
    run,
    emit: (chunk) => emitted.push(chunk),
    newId: (() => {
      let index = 0;
      return () => `id-${(index += 1)}`;
    })(),
    ...overrides,
    emitted,
  };
}

function archiveCall(id = "call-1") {
  return new AIMessage({
    content: "",
    tool_calls: [{ id, name: "workspace.archive", args: {} }],
  });
}

function readCall() {
  return new AIMessage({
    content: "",
    tool_calls: [
      {
        id: "call-read",
        name: "doc.read",
        args: { workspaceId: "ws-1", view: { kind: "outline" } },
      },
    ],
  });
}

describe("the agent graph", () => {
  it("answers from the document, with the read shown as a tool call", async () => {
    const model = new ScriptedChatModel([readCall(), new AIMessage("The document says hello.")]);
    const deps = dependencies(model);

    const outcome = await runAgentTurn(deps, "What does the document say?");

    expect(outcome).toEqual({ status: "idle" });
    expect(model.calls).toHaveLength(2);
    expect(model.toolsBound[0]).toEqual([
      "doc.read",
      "doc.append",
      "doc.replace",
      "workspace.archive",
      "workspace.restore",
    ]);

    expect(deps.emitted).toContainEqual({
      type: "tool-input-available",
      toolCallId: "call-read",
      toolName: "doc.read",
      input: { workspaceId: "ws-1", view: { kind: "outline" } },
    });
    expect(deps.emitted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "text-delta", delta: "The document says hello." }),
      ]),
    );

    const transcript = await readCheckpoint(deps);
    expect(transcript.map((message) => message.getType())).toEqual(["human", "ai", "tool", "ai"]);
  });

  it("applies an ordinary agent write without an approval card", async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-append",
            name: "doc.append",
            args: { block: { kind: "paragraph", level: null, text: "Risks" } },
          },
        ],
      }),
      new AIMessage("Added a risks section."),
    ]);
    const deps = dependencies(model);

    const outcome = await runAgentTurn(deps, "Add a risks section");

    expect(outcome).toEqual({ status: "idle" });
    await expect(deps.approvals.get("approval-1")).resolves.toBeNull();
    expect(deps.emitted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "tool-output-available", toolCallId: "call-append" }),
      ]),
    );
  });

  it("parks an archive before anything changes, then commits it once approved", async () => {
    const checkpointer = new MemorySaver();
    const workspacesPort = workspaces();
    const rooms = createInMemoryRoomOwner({
      rooms: [{ room: { kind: "doc", id: "doc-1", accountId: "account-1" }, content: brief }],
    });
    const approvals = approvalStore();
    const catalog = createToolCatalog({ workspaces: workspacesPort.port, rooms });

    const first = new ScriptedChatModel([archiveCall()]);
    const parkedOutcome = await runAgentTurn(
      {
        ...dependencies(first, { checkpointer, catalog, approvals: approvals.store }),
      },
      "Archive this workspace",
    );

    expect(parkedOutcome).toEqual({ status: "awaiting_approval" });
    expect(workspacesPort.archived()).toBe(false);
    expect(workspacesPort.archivals).toEqual([]);

    const parked = [...approvals.rows.values()][0];
    expect(parked).toMatchObject({
      status: "pending",
      capability: "workspace.archive",
      input: { workspaceId: "ws-1" },
      card: { title: "Archive workspace", target: "Product brief" },
    });

    approvals.decide("approved");

    const second = new ScriptedChatModel([new AIMessage("Archived.")]);
    const resumed = await resumeAgentTurn(
      dependencies(second, { checkpointer, catalog, approvals: approvals.store }),
      { decision: "approve", decidedByUserId: "user-ada" },
    );

    expect(resumed).toEqual({ status: "idle" });
    expect(workspacesPort.archived()).toBe(true);

    const transcript = await readCheckpoint(
      dependencies(second, { checkpointer, catalog, approvals: approvals.store }),
    );
    const result = transcript.find(isToolMessage);

    expect(JSON.parse(textOf(result?.content))).toMatchObject({ ok: true, archived: true });
  });

  it("applies nothing when the person rejects the card", async () => {
    const checkpointer = new MemorySaver();
    const workspacesPort = workspaces();
    const rooms = createInMemoryRoomOwner({
      rooms: [{ room: { kind: "doc", id: "doc-1", accountId: "account-1" }, content: brief }],
    });
    const approvals = approvalStore();
    const catalog = createToolCatalog({ workspaces: workspacesPort.port, rooms });

    await runAgentTurn(
      dependencies(new ScriptedChatModel([archiveCall()]), {
        checkpointer,
        catalog,
        approvals: approvals.store,
      }),
      "Archive this workspace",
    );
    approvals.decide("rejected");

    const resumed = await resumeAgentTurn(
      dependencies(new ScriptedChatModel([new AIMessage("I did not archive it.")]), {
        checkpointer,
        catalog,
        approvals: approvals.store,
      }),
      { decision: "reject", decidedByUserId: "user-ada" },
    );

    expect(resumed).toEqual({ status: "idle" });
    expect(workspacesPort.archived()).toBe(false);

    const transcript = await readCheckpoint(
      dependencies(new ScriptedChatModel([]), {
        checkpointer,
        catalog,
        approvals: approvals.store,
      }),
    );
    const result = transcript.find(isToolMessage);

    expect(textOf(result?.content)).toContain("did not approve");
  });

  it("refuses to commit a card the person never approved", async () => {
    const checkpointer = new MemorySaver();
    const workspacesPort = workspaces();
    const rooms = createInMemoryRoomOwner({
      rooms: [{ room: { kind: "doc", id: "doc-1", accountId: "account-1" }, content: brief }],
    });
    const approvals = approvalStore();
    const catalog = createToolCatalog({ workspaces: workspacesPort.port, rooms });

    await runAgentTurn(
      dependencies(new ScriptedChatModel([archiveCall()]), {
        checkpointer,
        catalog,
        approvals: approvals.store,
      }),
      "Archive this workspace",
    );

    // A resume that claims approval without a decided row: the commit reads the
    // row, not the message, and refuses.
    const resumed = await resumeAgentTurn(
      dependencies(new ScriptedChatModel([new AIMessage("Nothing changed.")]), {
        checkpointer,
        catalog,
        approvals: approvals.store,
      }),
      { decision: "approve", decidedByUserId: "user-ada" },
    );

    expect(resumed).toEqual({ status: "idle" });
    expect(workspacesPort.archived()).toBe(false);

    const transcript = await readCheckpoint(
      dependencies(new ScriptedChatModel([]), {
        checkpointer,
        catalog,
        approvals: approvals.store,
      }),
    );
    const result = transcript.find(isToolMessage);

    expect(textOf(result?.content)).toContain("did not approve this change");
  });

  it("asks the model to revise, and after two replans reports the disagreement", async () => {
    const checkpointer = new MemorySaver();
    const workspacesPort = workspaces();
    const rooms = createInMemoryRoomOwner({
      rooms: [{ room: { kind: "doc", id: "doc-1", accountId: "account-1" }, content: brief }],
    });
    const approvals = approvalStore();
    const catalog = createToolCatalog({ workspaces: workspacesPort.port, rooms });
    const model = new ScriptedChatModel([
      archiveCall("call-1"),
      archiveCall("call-2"),
      archiveCall("call-3"),
      new AIMessage("Understood — I will not archive it."),
    ]);
    const composed = dependencies(model, {
      checkpointer,
      catalog,
      approvals: approvals.store,
    });

    await runAgentTurn(composed, "Archive this workspace");

    for (const note of ["Not this one", "Still not this one", "No means no"]) {
      approvals.decide("rejected");
      const resumed = await resumeAgentTurn(composed, {
        decision: "revise",
        note,
        decidedByUserId: "user-ada",
      });
      if (note !== "No means no") expect(resumed).toEqual({ status: "awaiting_approval" });
    }

    const transcript = await readCheckpoint(composed);
    const results = transcript.filter(isToolMessage).map((message) => textOf(message.content));

    expect(results[0]).toContain("asked you to revise");
    expect(results[1]).toContain("asked you to revise");
    expect(results[2]).toContain("final answer");
    expect(workspacesPort.archived()).toBe(false);
  });

  it("streams the model's thinking before the answer it produces", async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "The document says hello.",
        additional_kwargs: { reasoning_content: "I should read the document." },
      }),
    ]);
    const deps = dependencies(model);

    await runAgentTurn(deps, "What does the document say?");

    expect(deps.emitted).toEqual([
      { type: "reasoning-start", id: "id-1" },
      { type: "reasoning-delta", id: "id-1", delta: "I should read the document." },
      { type: "reasoning-end", id: "id-1" },
      { type: "text-start", id: "id-2" },
      { type: "text-delta", id: "id-2", delta: "The document says hello." },
      { type: "text-end", id: "id-2" },
    ]);
  });

  it("records the token usage of every model call", async () => {
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "Hello.",
        usage_metadata: { input_tokens: 12, output_tokens: 5, total_tokens: 17 },
      }),
    ]);
    const usages: { inputTokens: number; outputTokens: number }[] = [];

    await runAgentTurn(dependencies(model, { onUsage: (usage) => usages.push(usage) }), "Hi.");

    expect(usages).toEqual([{ inputTokens: 12, outputTokens: 5 }]);
  });

  it("carries the thread's history from the checkpoint into the next turn", async () => {
    const checkpointer = new MemorySaver();
    const first = dependencies(new ScriptedChatModel([new AIMessage("A product brief.")]), {
      checkpointer,
    });

    await runAgentTurn(first, "What is this?");

    const second = new ScriptedChatModel([new AIMessage("It is still a product brief.")]);
    await runAgentTurn(dependencies(second, { checkpointer }), "And now?");

    expect(second.calls[0]?.messages.map((message) => message.getType())).toEqual([
      "system",
      "human",
      "ai",
      "human",
    ]);
    expect(second.calls[0]?.messages.at(-1)).toBeInstanceOf(HumanMessage);
  });

  it("aborts at the next model call when the person can no longer act", async () => {
    const model = new ScriptedChatModel([new AIMessage("Never reached.")]);
    const authority = scriptedAuthority();
    authority.refuse({ ok: false, status: "aborted", reason: "membership-removed" });

    const outcome = await runAgentTurn(
      dependencies(model, { authority: authority.authority }),
      "Read the document.",
    );

    expect(outcome).toEqual({ status: "aborted", reason: "membership-removed" });
    expect(model.calls).toHaveLength(0);
  });

  it("stops where it is when the person stops the run", async () => {
    const model = new ScriptedChatModel([new AIMessage("Unused.")]);
    const authority = scriptedAuthority();
    authority.refuse({ ok: false, status: "stopped", reason: "stopped-by-person" });

    const outcome = await runAgentTurn(
      dependencies(model, { authority: authority.authority }),
      "Answer slowly.",
    );

    expect(outcome).toEqual({ status: "stopped", reason: "stopped-by-person" });
    expect(model.calls).toHaveLength(0);
  });

  it("closes a tool call left without a result before the next model call", async () => {
    const checkpointer = new MemorySaver();
    let checks = 0;
    const crashing = dependencies(new ScriptedChatModel([readCall()]), {
      checkpointer,
      authority: {
        check: () => {
          checks += 1;
          return Promise.resolve<AuthorityVerdict>(
            checks === 1
              ? { ok: true }
              : { ok: false, status: "aborted", reason: "membership-removed" },
          );
        },
      },
    });
    await runAgentTurn(crashing, "Read the document.");

    const next = new ScriptedChatModel([new AIMessage("Here it is.")]);
    await runAgentTurn(dependencies(next, { checkpointer }), "Try again.");

    const shown = next.calls[0]?.messages ?? [];
    const cancelled = shown.find(isToolMessage);

    expect(cancelled?.content).toContain("cancelled");
    expect(cancelled?.tool_call_id).toBe("call-read");
  });

  it("cancels an in-flight model call through the run's abort signal", async () => {
    const controller = new AbortController();
    const model = new ScriptedChatModel([new AIMessage("Never reached.")]);
    controller.abort();

    await expect(
      runAgentTurn(dependencies(model, { signal: controller.signal }), "Answer."),
    ).rejects.toThrow();
  });

  it("keeps the complete transcript while trimming only the model's view", async () => {
    const checkpointer = new MemorySaver();
    const long = "x".repeat(20_000);
    const first = dependencies(new ScriptedChatModel([new AIMessage(long), new AIMessage(long)]), {
      checkpointer,
    });

    await runAgentTurn(first, "First.");
    await runAgentTurn(
      dependencies(new ScriptedChatModel([new AIMessage("Ok.")]), { checkpointer }),
      "Second.",
    );

    const second = new ScriptedChatModel([new AIMessage("Third.")]);
    await runAgentTurn(dependencies(second, { checkpointer }), "Third.");

    expect((await readCheckpoint(dependencies(second, { checkpointer }))).length).toBeGreaterThan(
      3,
    );
    const shown = second.calls[0]?.messages ?? [];
    const length = shown.reduce(
      (total, message) =>
        total + (typeof message.content === "string" ? message.content.length : 0),
      0,
    );
    expect(length).toBeLessThan(30_000);
  });
});
