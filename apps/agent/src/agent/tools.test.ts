import type { AgentApproval, ApplyInput, DocProjection, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { createToolCatalog } from "./tools";
import type { AgentRunContext, PrepareOutcome, PreparedCall } from "./tools";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "workspace:ws-run:user:user-1",
  messageId: "message-1",
  workspaceId: "ws-run",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

const brief: DocProjection = {
  blocks: [
    {
      id: "block-1",
      kind: "paragraph",
      level: 1,
      text: "Release codename is NIGHTJAR-7.",
      updatedBy: null,
    },
  ],
};

function workspaces(options: { archives?: boolean } = {}) {
  let record = {
    id: "ws-run",
    name: "Demo workspace",
    accountId: run.accountId,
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
      create: () => Promise.reject(new Error("The agent does not create workspaces.")),
      setArchived: (input: { id: string; archived: boolean; actorUserId: string | null }) => {
        archivals.push(input);
        if (options.archives !== false) record = { ...record, archived: input.archived };
        return Promise.resolve();
      },
    },
  };
}

function catalogFor(options: { archives?: boolean } = {}) {
  const workspacePort = workspaces(options);
  const rooms: RoomOwnerPort = createInMemoryRoomOwner({
    rooms: [{ room: { kind: "doc", id: "doc-1", accountId: run.accountId }, content: brief }],
  });

  return {
    ...workspacePort,
    catalog: createToolCatalog({ workspaces: workspacePort.port, rooms }),
  };
}

function approval(overrides: Partial<AgentApproval> = {}): AgentApproval {
  return {
    id: "approval-1",
    runId: run.runId,
    conversationId: run.conversationId,
    toolCallId: "call-1",
    capability: "workspace.archive",
    approval: "always",
    input: { workspaceId: "ws-run" },
    card: {
      title: "Archive workspace",
      target: "Demo workspace",
      consequence: "Everyone editing this workspace will be moved to read-only.",
    },
    status: "approved",
    requestedByUserId: "user-1",
    decidedByUserId: "user-1",
    note: null,
    createdAt: new Date("2026-11-30T12:00:00.000Z"),
    expiresAt: new Date("2027-12-01T12:00:00.000Z"),
    decidedAt: new Date("2026-11-30T12:01:00.000Z"),
    ...overrides,
  };
}

function preparedOf(value: PrepareOutcome): PreparedCall {
  if (value.kind !== "ready") throw new Error("expected the call to be prepared");
  return value.prepared;
}

function canvasRooms(calls: ApplyInput[]): RoomOwnerPort {
  return {
    snapshot: () => Promise.reject(new Error("The test does not snapshot.")),
    apply: (input) => {
      calls.push(input);
      return Promise.resolve({ revision: "rev-2", applied: 1, mode: "server" });
    },
    save: () => Promise.resolve({ revision: "rev-2" }),
    revoke: () => Promise.resolve(),
    presence: () => Promise.resolve({ boards: 0 }),
    ack: () => Promise.resolve({ applied: true, revision: 2 }),
  };
}

describe("the agent's tool catalog", () => {
  it("does not ask the model for a workspace or a request key the run supplies", () => {
    const definitions = catalogFor().catalog.definitions();
    const shapeOf = (name: string) =>
      Object.keys(
        (
          definitions.find((definition) => definition.name === name)!.parameters as {
            properties?: Record<string, unknown>;
          }
        ).properties ?? {},
      );

    expect(shapeOf("doc.read")).toEqual(["view"]);
    expect(shapeOf("doc.append")).toEqual(["block"]);
    expect(shapeOf("doc.replace")).toEqual(["blockId", "block"]);
    expect(shapeOf("workspace.archive")).toEqual([]);
  });

  it("reads the model-only view of a canvas write and stamps the replay key", async () => {
    const calls: ApplyInput[] = [];
    const catalog = createToolCatalog({
      workspaces: {
        findById: (id) =>
          Promise.resolve({
            id,
            name: "Demo workspace",
            accountId: run.accountId,
            docRoomId: "doc-1",
            archived: false,
          }),
        listForAccount: () => Promise.reject(new Error("The agent does not list accounts.")),
        create: () => Promise.reject(new Error("The agent does not create workspaces.")),
        setArchived: () => Promise.resolve(),
      },
      rooms: canvasRooms(calls),
    });

    const definition = catalog
      .definitions()
      .find((candidate) => candidate.name === "canvas.create");
    expect(definition).toBeDefined();
    expect(
      Object.keys(
        (definition!.parameters as { properties?: Record<string, unknown> }).properties ?? {},
      ),
    ).not.toContain("idempotencyKey");

    const prepared = preparedOf(
      await catalog.prepare(
        {
          id: "call-1",
          name: "canvas.create",
          args: { shapes: [{ type: "note", id: "card-1" }] },
        },
        run,
      ),
    );
    const result = await catalog.execute(prepared, run);

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      idempotencyKey: "run-1-call-1",
      room: { kind: "canvas", id: "ws-run", accountId: "account-1" },
    });
  });

  it("reads the run's workspace when the model supplies only the view", async () => {
    const { catalog } = catalogFor();

    const result = await catalog.execute(
      preparedOf(
        await catalog.prepare(
          { id: "call-1", name: "doc.read", args: { view: { kind: "outline" } } },
          run,
        ),
      ),
      run,
    );

    expect(result).toMatchObject({ ok: true, output: { ok: true, blocks: brief.blocks } });
  });

  it("gives a retried turn the same request key, so the write applies once", async () => {
    const { catalog } = catalogFor();
    const call = {
      id: "call-1",
      name: "doc.append",
      args: { block: { kind: "paragraph", level: null, text: "Risks" } },
    };

    const first = preparedOf(await catalog.prepare(call, run));
    const retry = preparedOf(await catalog.prepare(call, run));

    expect(first.args.idempotencyKey).toBe(retry.args.idempotencyKey);

    const applied = await catalog.execute(first, run);
    const replayed = await catalog.execute(retry, run);

    expect(applied).toMatchObject({ ok: true, output: { ok: true, applied: 1 } });
    expect(replayed).toMatchObject({ ok: true, output: { ok: true, applied: 0 } });
  });

  it("refuses to run a gated call through the ordinary path", async () => {
    const { catalog, archived } = catalogFor();

    const prepared = preparedOf(
      await catalog.prepare({ id: "call-1", name: "workspace.archive", args: {} }, run),
    );

    expect(prepared.approval).toBe("always");

    const result = await catalog.execute(prepared, run);

    expect(result).toMatchObject({ ok: false, output: { code: "forbidden" } });
    expect(String((result.output as { error: string }).error)).toContain(
      "needs a person's approval",
    );
    expect(archived()).toBe(false);
  });

  it("refuses to commit a card that is still pending", async () => {
    const { catalog, archived } = catalogFor();

    const result = await catalog.commit({
      approval: approval({ status: "pending", decidedByUserId: null }),
      run,
    });

    expect(result).toMatchObject({ ok: false, output: { code: "forbidden" } });
    expect(archived()).toBe(false);
  });

  it("commits an approved card as the agent and confirms it by re-reading", async () => {
    const { catalog, archived, archivals } = catalogFor();

    const result = await catalog.commit({ approval: approval(), run });

    expect(result).toMatchObject({ ok: true, output: { ok: true, archived: true } });
    expect(archived()).toBe(true);
    expect(archivals[0]?.actorUserId).toBe("user-1");
  });

  it("reports a conflict when the re-read does not find the change", async () => {
    const { catalog } = catalogFor({ archives: false });

    const result = await catalog.commit({ approval: approval(), run });

    expect(result).toMatchObject({ ok: false, output: { code: "conflict" } });
    expect(String((result.output as { error: string }).error)).toContain("still listed as active");
  });

  it("refuses an approval for another run or another thread", async () => {
    const { catalog, archived } = catalogFor();

    const elsewhere = await catalog.commit({
      approval: approval({ runId: "run-2" }),
      run,
    });
    const otherThread = await catalog.commit({
      approval: approval({ conversationId: "another-thread" }),
      run,
    });

    expect(elsewhere.ok).toBe(false);
    expect(otherThread.ok).toBe(false);
    expect(archived()).toBe(false);
  });

  it("says whether the person the card was shown to could make the change", async () => {
    const { catalog } = catalogFor();

    await expect(catalog.canDecide(approval(), run)).resolves.toBe(true);
    await expect(
      catalog.canDecide(approval({ input: { workspaceId: "another-accounts-workspace" } }), run),
    ).resolves.toBe(false);
  });
});
