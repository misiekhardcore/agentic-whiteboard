import { AIMessage, isToolMessage } from "@langchain/core/messages";
import { MemorySaver } from "@langchain/langgraph";
import { approvalGatedCapabilities } from "@v2/capabilities";
import { auditMatching } from "@v2/capabilities/testing";
import type { DocProjection } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { ScriptedChatModel } from "../test-support/scripted-model";

import { declineMessage } from "./approvals";
import type { AgentGraphDependencies } from "./graph";
import {
  pendingApprovals,
  readCheckpoint,
  resumeAgentTurn,
  runAgentTurn,
  streamAgentTurn,
} from "./graph";
import { createToolCatalog } from "./tools";
import type { AgentRunContext } from "./tools";
import { toAgentUiStream } from "./ui-stream";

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
      list: () => Promise.resolve([]),
      countActive: () => Promise.resolve(0),
      createWithinLimit: () => Promise.reject(new Error("not expected")),
      restoreWithinLimit: (input: { id: string; actorUserId: string | null }) => {
        archivals.push({ id: input.id, archived: false, actorUserId: input.actorUserId });
        record = { ...record, archived: false };
        return Promise.resolve({ state: "restored" as const });
      },
      remove: () => Promise.reject(new Error("not expected")),
      setArchived: (input: { id: string; archived: boolean; actorUserId: string | null }) => {
        archivals.push(input);
        record = { ...record, archived: input.archived };
        return Promise.resolve();
      },
      move: () => Promise.reject(new Error("not expected")),
      update: () => Promise.reject(new Error("not expected")),
    },
  };
}

function archiveCall(id = "call-1") {
  return new AIMessage({
    content: "",
    tool_calls: [{ id, name: "workspace.archive", args: { workspaceId: "ws-1" } }],
  });
}

function gate(checkpointer = new MemorySaver()) {
  const workspacesPort = workspaces();
  const rooms = createInMemoryRoomOwner({
    rooms: [{ room: { kind: "doc", id: "doc-1", accountId: "account-1" }, content: brief }],
  });
  const catalog = createToolCatalog({ workspaces: workspacesPort.port, rooms });

  return {
    checkpointer,
    catalog,
    workspacesPort,
    dependencies(model: ScriptedChatModel): AgentGraphDependencies {
      return {
        model,
        catalog,
        authority: { check: () => Promise.resolve({ ok: true }) },
        checkpointer,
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
    expect(approvalGatedCapabilities.map((capability) => capability.name)).toEqual([
      "workspace.archive",
      "workspace.delete",
    ]);
    expect(
      approvalGatedCapabilities.some((capability) => capability.name === "workspace.restore"),
    ).toBe(false);
  });
});

describe("what the model reads after a decline", () => {
  const description = "Archive workspace — Product brief. Everyone editing moves to read-only.";

  it("names the interrupt and says nothing changed when a person rejects it", () => {
    expect(declineMessage({ description, decision: "reject", note: null })).toBe(
      `The person did not approve: ${description} Nothing was changed.`,
    );
    expect(declineMessage({ description, decision: "reject", note: "Not yet." })).toContain(
      "Their note: Not yet.",
    );
  });

  it("asks the model to propose a different change on a revise", () => {
    const revise = declineMessage({
      description,
      decision: "revise",
      note: "Add a Risks heading.",
    });

    expect(revise).toContain(`asked you to revise this change: ${description}`);
    expect(revise).toContain("Their note: Add a Risks heading.");
    expect(revise).toContain("Propose a different change.");
  });
});

describe("a parked call", () => {
  it("parks before anything changes, with the call held by the checkpoint alone", async () => {
    const scrub = gate();
    const first = new ScriptedChatModel([archiveCall()]);
    const dependencies = scrub.dependencies(first);

    const parked = await runAgentTurn(dependencies, "Archive this workspace");

    expect(parked).toEqual({ status: "awaiting_approval" });
    expect(scrub.workspacesPort.archived()).toBe(false);
    expect(scrub.workspacesPort.archivals).toEqual([]);

    const [parkedCall] = await pendingApprovals(dependencies);
    expect(parkedCall).toMatchObject({
      toolCallId: "call-1",
      capability: "workspace.archive",
      args: { workspaceId: "ws-1" },
    });
    expect(parkedCall?.description).toContain("Archive a workspace");
  });

  it("streams up to the interrupt without an approval request payload", async () => {
    const scrub = gate();
    const dependencies = scrub.dependencies(new ScriptedChatModel([archiveCall()]));

    const turn = await streamAgentTurn(dependencies, "Archive this workspace");
    const reader = toAgentUiStream(turn.events, turn.toolOutputs).getReader();
    const chunks: unknown[] = [];

    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }

    expect(await turn.result).toEqual({ ok: true, outcome: { status: "awaiting_approval" } });
    expect(chunks.some((chunk) => (chunk as { type?: unknown }).type === "error")).toBe(false);
    expect(
      chunks.some((chunk) => (chunk as { type?: unknown }).type === "tool-output-available"),
    ).toBe(false);
    expect(JSON.stringify(chunks)).not.toContain("tool_approval");
    expect(JSON.stringify(chunks)).not.toContain("actionRequests");
  });

  it("commits once when the person approves", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");

    const second = new ScriptedChatModel([new AIMessage("Archived.")]);
    const resumed = await resumeAgentTurn(scrub.dependencies(second), {
      toolCallId: "call-1",
      decision: "approve",
    });

    expect(resumed).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archived()).toBe(true);
    expect(scrub.workspacesPort.archivals).toEqual([
      {
        id: "ws-1",
        archived: true,
        actorUserId: "user-ada",
        audit: auditMatching({
          actorType: "AGENT",
          requestedByUserId: "user-ada",
          runId: "run-1",
          approvedByUserId: "user-ada",
        }),
      },
    ]);

    const results = toolResults(await readCheckpoint(scrub.dependencies(second)));
    expect(JSON.parse(results[0] ?? "{}")).toMatchObject({ ok: true, archived: true });
  });

  it("writes nothing when the person declines, and hands the model the note", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");

    const resumed = await resumeAgentTurn(
      scrub.dependencies(new ScriptedChatModel([new AIMessage("I did not archive it.")])),
      { toolCallId: "call-1", decision: "reject", note: "Add a Risks heading instead." },
    );

    expect(resumed).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archived()).toBe(false);

    const results = toolResults(
      await readCheckpoint(scrub.dependencies(new ScriptedChatModel([]))),
    );
    expect(results[0]).toContain("Add a Risks heading instead.");
  });

  it("runs a read in a resumed turn, which is not the call that was approved", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");

    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [
          {
            id: "call-2",
            name: "doc.read",
            args: { workspaceId: "ws-1", view: { kind: "outline" } },
          },
        ],
      }),
      new AIMessage("The document has one paragraph."),
    ]);
    const resumed = await resumeAgentTurn(scrub.dependencies(model), {
      toolCallId: "call-1",
      decision: "reject",
      note: "Add a Risks heading instead.",
    });

    expect(resumed).toEqual({ status: "idle" });
    const results = toolResults(
      await readCheckpoint(scrub.dependencies(new ScriptedChatModel([]))),
    );
    expect(results[1]).not.toContain("needs a person's approval");
    expect(JSON.parse(results[1] ?? "{}")).toMatchObject({ ok: true });
  });

  it("parks two gated calls separately, so each is answered on its own", async () => {
    const scrub = gate();
    const model = new ScriptedChatModel([
      new AIMessage({
        content: "",
        tool_calls: [
          { id: "call-1", name: "workspace.archive", args: { workspaceId: "ws-1" } },
          { id: "call-2", name: "workspace.archive", args: { workspaceId: "ws-1" } },
        ],
      }),
      new AIMessage("Archived the first."),
    ]);
    const dependencies = scrub.dependencies(model);

    const parked = await runAgentTurn(dependencies, "Archive both workspaces");

    expect(parked).toEqual({ status: "awaiting_approval" });
    const pending = await pendingApprovals(dependencies);
    expect(pending.map((call) => call.toolCallId)).toEqual(["call-1", "call-2"]);

    const resumed = await resumeAgentTurn(
      scrub.dependencies(new ScriptedChatModel([new AIMessage("Archived the first.")])),
      { toolCallId: "call-1", decision: "approve" },
    );

    expect(resumed).toEqual({ status: "awaiting_approval" });
    expect(scrub.workspacesPort.archivals).toHaveLength(1);

    const last = await resumeAgentTurn(
      scrub.dependencies(new ScriptedChatModel([new AIMessage("Archived the second.")])),
      { toolCallId: "call-2", decision: "approve" },
    );

    expect(last).toEqual({ status: "idle" });
    expect(scrub.workspacesPort.archivals).toHaveLength(2);
  });

  it("parks the next proposal after a revise", async () => {
    const scrub = gate();
    const model = new ScriptedChatModel([archiveCall("call-1"), archiveCall("call-2")]);
    const composed = scrub.dependencies(model);

    await runAgentTurn(composed, "Archive this workspace");

    const resumed = await resumeAgentTurn(composed, {
      toolCallId: "call-1",
      decision: "revise",
      note: "Not this one.",
    });

    expect(resumed).toEqual({ status: "awaiting_approval" });
    expect(
      (await pendingApprovals(scrub.dependencies(new ScriptedChatModel([])))).map(
        (call) => call.toolCallId,
      ),
    ).toEqual(["call-2"]);
  });

  it("answers a second resume with nothing, so one card commits once", async () => {
    const scrub = gate();
    await runAgentTurn(scrub.dependencies(new ScriptedChatModel([archiveCall()])), "Archive it");

    const answer = {
      toolCallId: "call-1",
      decision: "approve" as const,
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
        tool_calls: [
          { id: "call-restore", name: "workspace.restore", args: { workspaceId: "ws-1" } },
        ],
      }),
      new AIMessage("Restored."),
    ]);

    const outcome = await runAgentTurn(scrub.dependencies(model), "Restore ws-1");

    expect(outcome).toEqual({ status: "idle" });
    await expect(pendingApprovals(scrub.dependencies(model))).resolves.toEqual([]);
    expect(scrub.workspacesPort.archivals).toHaveLength(1);
  });
});
