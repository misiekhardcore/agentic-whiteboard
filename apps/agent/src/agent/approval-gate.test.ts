import { AIMessage, isToolMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import type { AgentApproval, ApprovalStatus, DocProjection } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel } from "../test-support/scripted-model";

import { declineMessage } from "./approvals";
import type { ApprovalStore } from "./approvals";
import type { AgentGraphDependencies } from "./graph";
import { gatedCapabilities, readCheckpoint, resumeAgentTurn, runAgentTurn } from "./graph";
import { createToolCatalog } from "./tools";
import type { AgentRunContext } from "./tools";

/**
 * The approval gate, now expressed as `humanInTheLoopMiddleware` in per-call
 * mode. The interrupt suspends the call; the `agent_approval` row is the
 * projection the person answers and the commit re-reads.
 */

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

/** The durable projection, in memory: the row the card is read from. */
function approvalRows() {
  const rows = new Map<string, AgentApproval>();

  const store: ApprovalStore = {
    park: (input) => {
      const existing = [...rows.values()].find(
        (row) => row.runId === input.run.runId && row.toolCallId === input.toolCallId,
      );
      if (existing !== undefined) return Promise.resolve(existing);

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
    forCall: (runId, toolCallId) =>
      Promise.resolve(
        [...rows.values()].find((row) => row.runId === runId && row.toolCallId === toolCallId) ??
          null,
      ),
    revisions: (conversationId) =>
      Promise.resolve(
        [...rows.values()].filter(
          (row) =>
            row.conversationId === conversationId && row.status === "rejected" && row.note !== null,
        ).length,
      ),
  };

  return {
    store,
    rows,
    decide(status: ApprovalStatus, note: string | null = null, decidedByUserId = "user-ada") {
      const row = [...rows.values()].at(-1);
      if (row === undefined) throw new Error("no approval was parked");
      rows.set(row.id, { ...row, status, note, decidedByUserId, decidedAt: new Date() });
      return row;
    },
  };
}

function archiveCall(id = "call-1") {
  return new AIMessage({
    content: "",
    // No workspace id: the run supplies it, which is what makes the row's target
    // the store's and not the model's.
    tool_calls: [{ id, name: "workspace.archive", args: {} }],
  });
}

function gate(checkpointer = new MemorySaver()) {
  const workspacesPort = workspaces();
  const rooms = createInMemoryRoomOwner({
    rooms: [{ room: { kind: "doc", id: "doc-1", accountId: "account-1" }, content: brief }],
  });
  const approvals = approvalRows();
  const catalog = createToolCatalog({ workspaces: workspacesPort.port, rooms });

  return {
    checkpointer,
    catalog,
    approvals,
    workspacesPort,
    dependencies(model: ScriptedChatModel): AgentGraphDependencies {
      return {
        model,
        catalog,
        authority: { check: () => Promise.resolve({ ok: true }) },
        checkpointer,
        approvals: approvals.store,
        run,
      };
    },
  };
}

function toolResults(messages: { content: unknown }[]): string[] {
  return messages.filter(isToolMessage).map((message) => textOf(message.content));
}

describe("the approval policy", () => {
  it("is the registry: every capability that declares an approval, and only those", () => {
    expect(gatedCapabilities.map((capability) => capability.name)).toEqual(["workspace.archive"]);
    // `workspace.restore` is the same shape of change without a declared gate.
    expect(gatedCapabilities.some((capability) => capability.name === "workspace.restore")).toBe(
      false,
    );
  });
});

describe("what the model reads after a decline", () => {
  const card = {
    title: "Archive workspace",
    target: "Product brief",
    consequence: "Everyone editing moves to read-only.",
  };

  it("names the card and says nothing changed when a person rejects it", () => {
    expect(declineMessage({ card, decision: "reject", note: null, priorRevisions: 0 })).toBe(
      'The person did not approve "Archive workspace" for Product brief. Nothing was changed.',
    );
    expect(
      declineMessage({ card, decision: "reject", note: "Not yet.", priorRevisions: 0 }),
    ).toContain("Their note: Not yet.");
  });

  it("asks for a different change, then reports the disagreement after two replans", () => {
    const first = declineMessage({
      card,
      decision: "revise",
      note: "Add a Risks heading.",
      priorRevisions: 0,
    });
    const third = declineMessage({
      card,
      decision: "revise",
      note: "No means no.",
      priorRevisions: 2,
    });

    expect(first).toContain('asked you to revise "Archive workspace" for Product brief');
    expect(first).toContain("Propose a different change.");
    expect(third).toContain("asked you to revise this change twice");
    expect(third).toContain("their final answer: No means no.");
  });
});

describe("a parked call through the middleware", () => {
  it("parks before anything changes, naming the row the store holds", async () => {
    const scrub = gate();
    const first = new ScriptedChatModel([archiveCall()]);

    const parked = await runAgentTurn(scrub.dependencies(first), "Archive this workspace");

    expect(parked).toEqual({ status: "awaiting_approval" });
    expect(scrub.workspacesPort.archived()).toBe(false);
    expect(scrub.workspacesPort.archivals).toEqual([]);

    const row = [...scrub.approvals.rows.values()][0];
    expect(row).toMatchObject({
      status: "pending",
      capability: "workspace.archive",
      toolCallId: "call-1",
      input: { workspaceId: "ws-1" },
      card: { title: "Archive workspace", target: "Product brief" },
    });
  });

  it("commits once when the person approves", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");
    scrub.approvals.decide("approved");

    const second = new ScriptedChatModel([new AIMessage("Archived.")]);
    const resumed = await resumeAgentTurn(scrub.dependencies(second), {
      toolCallId: "call-1",
      decision: "approve",
      decidedByUserId: "user-ada",
    });

    expect(resumed).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archived()).toBe(true);
    expect(scrub.workspacesPort.archivals).toHaveLength(1);

    const results = toolResults(await readCheckpoint(scrub.dependencies(second)));
    expect(JSON.parse(results[0] ?? "{}")).toMatchObject({ ok: true, archived: true });
  });

  it("writes nothing when the person declines, and hands the model the note", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");
    scrub.approvals.decide("rejected", "Add a Risks heading instead.");

    const note =
      'The person did not approve "Archive workspace" for Product brief. Nothing was changed. Their note: Add a Risks heading instead.';
    const resumed = await resumeAgentTurn(
      scrub.dependencies(new ScriptedChatModel([new AIMessage("I did not archive it.")])),
      { toolCallId: "call-1", decision: "reject", message: note, decidedByUserId: "user-ada" },
    );

    expect(resumed).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archived()).toBe(false);

    const results = toolResults(
      await readCheckpoint(scrub.dependencies(new ScriptedChatModel([]))),
    );
    expect(results[0]).toContain("Add a Risks heading instead.");
  });

  it("runs a read in a resumed turn, which has no row to be asked for", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");
    scrub.approvals.decide("rejected", "Add a Risks heading instead.");

    // What a real model does with the note: it looks at the document before
    // proposing the change the person asked for. Reads run during reasoning, so
    // the resumed turn's write path must not claim them.
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-2", name: "doc.read", args: { view: { kind: "outline" } } }],
      }),
      new AIMessage("The document has one paragraph."),
    ]);
    const resumed = await resumeAgentTurn(scrub.dependencies(model), {
      toolCallId: "call-1",
      decision: "reject",
      message:
        'The person asked you to revise "Archive workspace" for Product brief: Add a Risks heading instead. Nothing was changed.',
      decidedByUserId: "user-ada",
    });

    expect(resumed).toEqual({ status: "idle" });
    const results = toolResults(
      await readCheckpoint(scrub.dependencies(new ScriptedChatModel([]))),
    );
    expect(results[1]).not.toContain("no longer on record");
    expect(JSON.parse(results[1] ?? "{}")).toMatchObject({ ok: true });
  });

  it("refuses a resume whose row was never approved", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");

    // The checkpoint says "approve"; the durable row is the door, and it is
    // still pending, so the capability does not run.
    const resumed = await resumeAgentTurn(
      scrub.dependencies(new ScriptedChatModel([new AIMessage("Nothing changed.")])),
      { toolCallId: "call-1", decision: "approve", decidedByUserId: "user-ada" },
    );

    expect(resumed).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archived()).toBe(false);

    const results = toolResults(
      await readCheckpoint(scrub.dependencies(new ScriptedChatModel([]))),
    );
    expect(results[0]).toContain("not approved");
  });

  it("answers a parked call whose row is gone instead of running it", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");
    const row = [...scrub.approvals.rows.values()][0];
    if (row === undefined) throw new Error("no approval was parked");
    scrub.approvals.rows.delete(row.id);

    const resumed = await resumeAgentTurn(
      scrub.dependencies(new ScriptedChatModel([new AIMessage("Nothing changed.")])),
      { toolCallId: "call-1", decision: "approve", decidedByUserId: "user-ada" },
    );

    expect(resumed).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archived()).toBe(false);

    const results = toolResults(
      await readCheckpoint(scrub.dependencies(new ScriptedChatModel([]))),
    );
    expect(results[0]).toContain("no longer on record");
  });

  it("parks the next proposal after a revise, so the budget can keep counting", async () => {
    const scrub = gate();
    const model = new ScriptedChatModel([archiveCall("call-1"), archiveCall("call-2")]);
    const composed = scrub.dependencies(model);

    await runAgentTurn(composed, "Archive this workspace");
    scrub.approvals.decide("rejected", "Not this one");

    const resumed = await resumeAgentTurn(composed, {
      toolCallId: "call-1",
      decision: "revise",
      message:
        'The person asked you to revise "Archive workspace" for Product brief: Not this one. Nothing was changed. Propose a different change.',
      decidedByUserId: "user-ada",
    });

    expect(resumed).toEqual({ status: "awaiting_approval" });
    expect([...scrub.approvals.rows.values()].map((row) => row.toolCallId)).toEqual([
      "call-1",
      "call-2",
    ]);
    expect(await scrub.approvals.store.revisions(run.conversationId)).toBe(1);
  });

  it("answers a second resume with nothing, so one card commits once", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");
    scrub.approvals.decide("approved");

    const answer = {
      toolCallId: "call-1",
      decision: "approve" as const,
      decidedByUserId: "user-ada",
    };
    await resumeAgentTurn(
      scrub.dependencies(new ScriptedChatModel([new AIMessage("Done.")])),
      answer,
    );
    const again = await resumeAgentTurn(scrub.dependencies(new ScriptedChatModel([])), answer);

    expect(again).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archivals).toHaveLength(1);
  });

  it("does not park a capability that declares no approval", async () => {
    const scrub = gate();
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [{ id: "call-restore", name: "workspace.restore", args: {} }],
      }),
      new AIMessage("Restored."),
    ]);

    const outcome = await runAgentTurn(scrub.dependencies(model), "Restore ws-1");

    expect(outcome).toEqual({ status: "idle" });
    expect(scrub.approvals.rows.size).toBe(0);
    expect(scrub.workspacesPort.archivals).toHaveLength(1);
  });
});
