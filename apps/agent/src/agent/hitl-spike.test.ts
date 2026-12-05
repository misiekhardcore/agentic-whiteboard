import { HumanMessage } from "@langchain/core/messages";
import { Command, MemorySaver } from "@langchain/langgraph";
import type { WorkspaceReader } from "@v2/capabilities";
import {
  FakeToolCallingModel,
  createAgent,
  humanInTheLoopMiddleware,
  isToolApprovalInterrupt,
} from "langchain";
import { describe, expect, it } from "vitest";

import {
  agentActorFor,
  contextFor,
  gated,
  interruptOnFromRegistry,
  missingFrom,
  toolsFor,
} from "./hitl-spike";

/**
 * The middleware spike's proof. It runs the real policy (generated from the
 * registry) and the real `workspace.archive` capability over a workspace port,
 * so a decision here is a capability call, not a stubbed handler.
 */

const ACTOR = { runId: "run-1", accountId: "acct-1", requestedByUserId: "user-1" };

type Row = { name: string; archived?: boolean };

function workspaces(rows: Record<string, Row>) {
  const writes: { id: string; archived: boolean; actorUserId: string | null }[] = [];

  const port: WorkspaceReader = {
    findById: (id) => {
      const row = rows[id];
      return Promise.resolve(
        row === undefined
          ? null
          : {
              id,
              name: row.name,
              accountId: "acct-1",
              docRoomId: `doc_${id}`,
              archived: row.archived === true,
            },
      );
    },
    listForAccount: () => Promise.resolve([]),
    create: () => Promise.reject(new Error("not in this spike")),
    setArchived: (input) => {
      writes.push(input);
      const row = rows[input.id];
      if (row !== undefined) row.archived = input.archived;
      return Promise.resolve();
    },
  };

  return { port, writes };
}

type Call = { id: string; name: string; args: Record<string, unknown> };

function agentWith(calls: Call[][], port: WorkspaceReader) {
  const context = () => contextFor(agentActorFor(ACTOR), port);

  return createAgent({
    model: new FakeToolCallingModel({ toolCalls: calls }),
    tools: toolsFor(context),
    middleware: [
      humanInTheLoopMiddleware({
        interruptMode: "per_call",
        interruptOn: interruptOnFromRegistry(context),
      }),
    ],
    checkpointer: new MemorySaver(),
  });
}

type Interrupt = { id: string; value: Record<string, unknown> };

function parked(result: unknown): Interrupt[] {
  const raw = (result as { __interrupt__?: unknown }).__interrupt__;
  return Array.isArray(raw) ? (raw as Interrupt[]) : [];
}

const config = (thread: string) => ({ configurable: { thread_id: thread } });

const archiveCall = (workspaceId: string): Call => ({
  id: `call-${workspaceId}`,
  name: "workspace.archive",
  args: { workspaceId },
});

describe("the gate is the registry", () => {
  it("interrupts on every capability that declares an approval, and only those", () => {
    const { port } = workspaces({});
    const policy = interruptOnFromRegistry(() => contextFor(agentActorFor(ACTOR), port));

    expect(missingFrom(policy)).toEqual([]);
    expect(Object.keys(policy).sort()).toEqual(gated.map((c) => c.name).sort());
    // The one gate this slice ships; a capability added with an approval must
    // appear here without a second list to update.
    expect(Object.keys(policy)).toEqual(["workspace.archive"]);
  });

  it("keeps `when` a pure function of the call, because it re-runs on resume", () => {
    const { port } = workspaces({ "ws-1": { name: "Product brief" } });
    const policy = interruptOnFromRegistry(() => contextFor(agentActorFor(ACTOR), port));
    const call = { tool: undefined, toolCall: archiveCall("ws-1") } as never;
    const when = policy["workspace.archive"]?.when;

    expect(when?.(call)).toBe(true);
    expect(when?.(call)).toBe(true);
  });
});

describe("a parked approval through humanInTheLoopMiddleware", () => {
  it("raises one tool_approval interrupt and runs nothing before the answer", async () => {
    const { port, writes } = workspaces({ "ws-1": { name: "Product brief" } });
    const agent = agentWith([[archiveCall("ws-1")], []], port);

    const result = await agent.invoke(
      { messages: [new HumanMessage("Archive ws-1.")] },
      config("parked"),
    );
    const interrupts = parked(result);

    expect(interrupts).toHaveLength(1);
    expect(isToolApprovalInterrupt(interrupts[0] as never)).toBe(true);
    expect(interrupts[0]?.value).toMatchObject({
      type: "tool_approval",
      name: "workspace.archive",
      args: { workspaceId: "ws-1" },
    });
    expect(writes).toEqual([]);
  });

  it("names the workspace the store holds, never a name from the model's arguments", async () => {
    const { port } = workspaces({ "ws-1": { name: "Product brief" } });
    const agent = agentWith([[archiveCall("ws-1")], []], port);

    const result = await agent.invoke(
      { messages: [new HumanMessage("Archive ws-1.")] },
      config("naming"),
    );
    const value = parked(result)[0]?.value;
    const description = typeof value?.description === "string" ? value.description : "";

    expect(description).toContain("Archive workspace");
    expect(description).toContain("Product brief");
    expect(description).toContain("moved to read-only");
    expect(JSON.stringify(parked(result)[0]?.value.args)).not.toContain("Product brief");
  });

  it("applies the change once when the person approves", async () => {
    const { port, writes } = workspaces({ "ws-1": { name: "Product brief" } });
    const agent = agentWith([[archiveCall("ws-1")], []], port);
    const thread = config("approve");

    const result = await agent.invoke({ messages: [new HumanMessage("Archive ws-1.")] }, thread);
    const [interrupt] = parked(result);

    const finished = await agent.invoke(
      new Command({ resume: { [interrupt!.id]: { type: "approve" } } }),
      thread,
    );

    expect(writes).toEqual([{ id: "ws-1", archived: true, actorUserId: "user-1" }]);
    expect(parked(finished)).toEqual([]);
  });

  it("writes nothing on a reject and hands the model the person's note", async () => {
    const { port, writes } = workspaces({ "ws-1": { name: "Product brief" } });
    const agent = agentWith([[archiveCall("ws-1")], []], port);
    const thread = config("reject-note");

    const result = await agent.invoke({ messages: [new HumanMessage("Archive ws-1.")] }, thread);
    const [interrupt] = parked(result);

    const finished = await agent.invoke(
      new Command({
        resume: { [interrupt!.id]: { type: "reject", message: "Add a Risks heading instead." } },
      }),
      thread,
    );

    expect(writes).toEqual([]);
    expect(JSON.stringify((finished as { messages: unknown }).messages)).toContain(
      "Add a Risks heading instead.",
    );
  });

  it("writes nothing on a reject with no note", async () => {
    const { port, writes } = workspaces({ "ws-1": { name: "Product brief" } });
    const agent = agentWith([[archiveCall("ws-1")], []], port);
    const thread = config("reject-silent");

    const result = await agent.invoke({ messages: [new HumanMessage("Archive ws-1.")] }, thread);
    const [interrupt] = parked(result);

    await agent.invoke(new Command({ resume: { [interrupt!.id]: { type: "reject" } } }), thread);

    expect(writes).toEqual([]);
  });

  it("runs the call the person edited, not the one the model proposed", async () => {
    const { port, writes } = workspaces({
      "ws-1": { name: "Product brief" },
      "ws-2": { name: "Second brief" },
    });
    const agent = agentWith([[archiveCall("ws-1")], []], port);
    const thread = config("edit");

    const result = await agent.invoke({ messages: [new HumanMessage("Archive ws-1.")] }, thread);
    const [interrupt] = parked(result);

    await agent.invoke(
      new Command({
        resume: {
          [interrupt!.id]: {
            type: "edit",
            edited_action: { name: "workspace.archive", args: { workspaceId: "ws-2" } },
          },
        },
      }),
      thread,
    );

    expect(writes.map((write) => write.id)).toEqual(["ws-2"]);
  });

  it("does not park a capability that declares no approval", async () => {
    const { port, writes } = workspaces({ "ws-1": { name: "Product brief", archived: true } });
    const agent = agentWith(
      [[{ id: "call-restore", name: "workspace.restore", args: { workspaceId: "ws-1" } }], []],
      port,
    );

    const result = await agent.invoke(
      { messages: [new HumanMessage("Restore ws-1.")] },
      config("ungated"),
    );

    expect(parked(result)).toEqual([]);
    expect(writes).toEqual([{ id: "ws-1", archived: false, actorUserId: "user-1" }]);
  });
});
