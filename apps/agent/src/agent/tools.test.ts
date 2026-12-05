import type { ApplyInput, DocProjection, RoomOwnerPort } from "@v2/contracts";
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

  it("commits a prepared call as the person who approved it, and re-reads the change", async () => {
    const { catalog, archived, archivals } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare({ id: "call-1", name: "workspace.archive", args: {} }, run),
    );

    const result = await catalog.commit({ prepared, approverUserId: "user-1", run });

    expect(result).toMatchObject({ ok: true, output: { ok: true, archived: true } });
    expect(archived()).toBe(true);
    expect(archivals[0]?.actorUserId).toBe("user-1");
  });

  it("reports a conflict when the re-read does not find the change", async () => {
    const { catalog } = catalogFor({ archives: false });
    const prepared = preparedOf(
      await catalog.prepare({ id: "call-1", name: "workspace.archive", args: {} }, run),
    );

    const result = await catalog.commit({ prepared, approverUserId: "user-1", run });

    expect(result).toMatchObject({ ok: false, output: { code: "conflict" } });
    expect(String((result.output as { error: string }).error)).toContain("still listed as active");
  });

  it("refuses a commit the approver could not make themselves", async () => {
    const { catalog, archived } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare({ id: "call-1", name: "workspace.archive", args: {} }, run),
    );

    const result = await catalog.commit({
      prepared: {
        ...prepared,
        args: { ...prepared.args, workspaceId: "another-accounts-workspace" },
      },
      approverUserId: "user-1",
      run,
    });

    expect(result).toMatchObject({ ok: false, output: { code: "forbidden" } });
    expect(String((result.output as { error: string }).error)).toContain("yourself");
    expect(archived()).toBe(false);
  });

  it("says whether the person the card was shown to could make the change", async () => {
    const { catalog } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare({ id: "call-1", name: "workspace.archive", args: {} }, run),
    );

    await expect(catalog.canDecide(prepared, "user-1", run)).resolves.toBe(true);
    await expect(
      catalog.canDecide(
        { ...prepared, args: { ...prepared.args, workspaceId: "another-accounts-workspace" } },
        "user-1",
        run,
      ),
    ).resolves.toBe(false);
  });
});
