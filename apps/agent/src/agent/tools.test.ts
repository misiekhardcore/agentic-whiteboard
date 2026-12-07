import { convertToOpenAITool } from "@langchain/core/utils/function_calling";
import { capabilities } from "@v2/capabilities";
import type { ApplyInput, DocProjection, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createToolCatalog } from "./tools";
import type { AgentRunContext, AgentTool, PrepareOutcome, PreparedCall } from "./tools";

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

function workspaces() {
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
        record = { ...record, archived: input.archived };
        return Promise.resolve();
      },
    },
  };
}

function catalogFor() {
  const workspacePort = workspaces();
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

/** The fields the model is asked for, straight from the tool's own schema. */
function shapeOf(definition: AgentTool): string[] {
  return Object.keys((definition.schema as z.ZodObject<z.ZodRawShape>).shape);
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
  it("has exactly one definition per capability in the registry, and no other", () => {
    const definitions = catalogFor().catalog.definitions();

    expect(definitions.map((definition) => definition.name).sort()).toEqual(
      capabilities.map((capability) => capability.name).sort(),
    );
    expect(new Set(definitions.map((definition) => definition.name)).size).toBe(definitions.length);
  });

  it("answers a guidance capability with its record before authorizing", async () => {
    // The agent's billing port finds nothing, so an authorization attempt would
    // answer "that item could not be found". Getting the record proves the
    // treatment is resolved first and the guidance is never lost.
    const outcome = await catalogFor().catalog.prepare(
      { id: "call-1", name: "billing.checkout", args: { planId: "pro" } },
      run,
    );

    expect(outcome.kind).toBe("refused");
    if (outcome.kind !== "refused") throw new Error("expected the call to be refused");

    const output = outcome.result.output as { ok: boolean; code?: string; hint?: string };

    expect(output).toMatchObject({ ok: false, code: "forbidden" });
    expect(output.hint).toContain("Settings → Billing");
  });

  it("answers a human-only capability with its recorded reason", async () => {
    const outcome = await catalogFor().catalog.prepare(
      { id: "call-1", name: "workspace.create", args: {} },
      run,
    );

    expect(outcome.kind).toBe("refused");
    if (outcome.kind !== "refused") throw new Error("expected the call to be refused");

    const output = outcome.result.output as { ok: boolean; hint?: string };

    expect(output).toMatchObject({ ok: false, code: "forbidden" });
    expect(output.hint).toContain("another container");
  });

  it("does not ask the model for a workspace or a request key the run supplies", () => {
    const definitions = catalogFor().catalog.definitions();
    const shapeOfDefinition = (name: string) =>
      shapeOf(definitions.find((definition) => definition.name === name)!);

    expect(shapeOfDefinition("doc.read")).toEqual(["view"]);
    expect(shapeOfDefinition("doc.append")).toEqual(["block"]);
    expect(shapeOfDefinition("doc.replace")).toEqual(["blockId", "block"]);
    expect(shapeOfDefinition("workspace.archive")).toEqual([]);
  });

  it("sends the capability's own schema to the provider, limits and all", () => {
    // Nothing between the capability and the model trims a bound: the tool
    // carries the capability's input, so what the model reads is what `invoke`
    // validates.
    const definition = catalogFor()
      .catalog.definitions()
      .find((candidate) => candidate.name === "canvas.create");
    const parameters = JSON.stringify(
      (convertToOpenAITool(definition!) as { function: { parameters: unknown } }).function
        .parameters,
    );

    expect(parameters).toContain('"maxLength":10000');
    expect(parameters).toContain('"maxItems":50');
    expect(parameters).toContain('"pattern"');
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
    expect(shapeOf(definition!)).not.toContain("idempotencyKey");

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

  it("commits a prepared call as the person who approved it", async () => {
    const { catalog, archived, archivals } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare({ id: "call-1", name: "workspace.archive", args: {} }, run),
    );

    const result = await catalog.commit({ prepared, approverUserId: "user-1", run });

    expect(result).toMatchObject({ ok: true, output: { ok: true, archived: true } });
    expect(archived()).toBe(true);
    expect(archivals[0]?.actorUserId).toBe("user-1");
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
});
