import type { ToolDefinition } from "@langchain/core/language_models/base";
import type { BillingGateway, WorkspaceReader } from "@v2/capabilities";
import { capabilities, absentPorts } from "@v2/capabilities";
import { auditMatching } from "@v2/capabilities/testing";
import type { ApplyInput, DocProjection, Outcome, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, expectTypeOf, it } from "vitest";

import { createToolCatalog } from "./tools";
import type { AgentRunContext, PrepareOutcome, PreparedCall, ToolResult } from "./tools";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "workspace:ws-run:user:user-1",
  messageId: "message-1",
  workspaceId: "ws-run",
  organizationId: "org-1",
  memberId: "member-1",
  userId: "user-1",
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

function workspaces(activeCount = 0) {
  let record = {
    id: "ws-run",
    name: "Demo workspace",
    organizationId: run.organizationId,
    docRoomId: "doc-1",
    archived: false,
    permission: "edit" as const,
  };
  const archivals: { id: string; archived: boolean; actorUserId: string | null }[] = [];
  const creations: Parameters<WorkspaceReader["createWithinLimit"]>[0][] = [];
  const updates: Parameters<WorkspaceReader["update"]>[0][] = [];

  return {
    archivals,
    creations,
    updates,
    archived: () => record.archived,
    port: {
      findById: (id: string) => Promise.resolve(id === record.id ? record : null),
      list: () => Promise.resolve([]),
      countActive: () => Promise.resolve(activeCount),
      createWithinLimit: (input: Parameters<WorkspaceReader["createWithinLimit"]>[0]) => {
        creations.push(input);
        if (input.limit !== null && activeCount >= input.limit) {
          return Promise.resolve({ state: "limit-reached" as const, count: activeCount });
        }
        return Promise.resolve({
          state: "created" as const,
          workspace: { id: "ws-new", name: input.name, status: "PLANNING" as const },
        });
      },
      restoreWithinLimit: () => Promise.reject(new Error("not expected")),
      remove: () => Promise.reject(new Error("not expected")),
      setArchived: (input: { id: string; archived: boolean; actorUserId: string | null }) => {
        archivals.push(input);
        record = { ...record, archived: input.archived };
        return Promise.resolve();
      },
      move: () => Promise.reject(new Error("not expected")),
      update: (input: Parameters<WorkspaceReader["update"]>[0]) => {
        updates.push(input);
        record = { ...record, name: input.name ?? record.name };
        return Promise.resolve({
          id: record.id,
          name: record.name,
          description: input.description === undefined ? null : input.description,
          status: input.status ?? "PLANNING",
        });
      },
    },
  };
}

function catalogFor(options: { billing?: BillingGateway; active?: number } = {}) {
  const workspacePort = workspaces(options.active ?? 0);
  const rooms: RoomOwnerPort = createInMemoryRoomOwner({
    rooms: [
      { room: { kind: "doc", id: "doc-1", organizationId: run.organizationId }, content: brief },
    ],
  });

  return {
    ...workspacePort,
    catalog: createToolCatalog({
      workspaces: workspacePort.port,
      rooms,
      billing: options.billing,
    }),
  };
}

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

function billingFor(planId: "free" | "pro"): BillingGateway {
  return {
    ...absentPorts.billing,
    context: () =>
      Promise.resolve({
        organization: { id: run.organizationId, name: "Ada", personal: true },
        owner: { ownerType: "person", ownerId: run.organizationId },
        role: null,
        activeMembers: 1,
        memberId: "member-1",
      }),
    records: () =>
      Promise.resolve({
        entitlement: {
          planId,
          seats: 1,
          periodStart: inDays(-10),
          periodEnd: inDays(20),
        },
        credits: { used: 0, reserved: 0 },
        subscription: null,
        paymentFailure: null,
        invoices: [],
      }),
  };
}

function preparedOf(value: PrepareOutcome): PreparedCall {
  if (value.kind !== "ready") throw new Error("expected the call to be prepared");
  return value.prepared;
}

function fieldsOf(definition: ToolDefinition): string[] {
  const parameters = definition.function.parameters as {
    properties?: Record<string, unknown>;
  };

  return Object.keys(parameters.properties ?? {});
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
  it("spells a tool result as the shared outcome", () => {
    expectTypeOf<ToolResult>().toEqualTypeOf<Outcome<{ output: unknown }, { output: unknown }>>();
  });

  it("has exactly one definition per capability in the registry, plus update_plan", () => {
    const definitions = catalogFor().catalog.definitions();

    expect(definitions.map((definition) => definition.function.name).sort()).toEqual(
      [...capabilities.map((capability) => capability.name), "update_plan"].sort(),
    );
    expect(new Set(definitions.map((definition) => definition.function.name)).size).toBe(
      definitions.length,
    );
  });

  it("answers an organization-owned capability in run, without reading a port", async () => {
    const { catalog } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "billing_checkout", args: { planId: "pro" } },
        run,
      ),
    );

    const result = await catalog.execute(prepared, run);

    expect(result).toMatchObject({ ok: false, output: { ok: false, code: "forbidden" } });
    expect(String((result.output as { error: string }).error)).toContain("Settings → Billing");
  });

  it("creates a workspace for the agent, naming the person who asked", async () => {
    const { catalog, creations } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "workspace_create", args: { name: "Billing revamp" } },
        run,
      ),
    );

    const result = await catalog.execute(prepared, run);

    expect(result).toMatchObject({ ok: true, output: { ok: true } });
    expect(creations).toEqual([
      {
        organizationId: "org-1",
        name: "Billing revamp",
        description: null,
        createdBy: "user-1",
        limit: null,
        audit: auditMatching({
          actorType: "AGENT",
          actorUserId: "user-1",
          runId: "run-1",
        }),
      },
    ]);
  });

  it("reads the organization's own plan: a Pro entitlement with three active workspaces creates", async () => {
    const { catalog, creations } = catalogFor({ billing: billingFor("pro"), active: 3 });
    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "workspace_create", args: { name: "Fourth" } },
        run,
      ),
    );

    const result = await catalog.execute(prepared, run);

    expect(result).toMatchObject({ ok: true, output: { ok: true } });
    expect(creations[0]?.limit).toBeNull();
  });

  it("answers a Free organization at the limit with the sentence as a tool result", async () => {
    const { catalog, creations } = catalogFor({ billing: billingFor("free"), active: 3 });
    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "workspace_create", args: { name: "Fourth" } },
        run,
      ),
    );

    const result = await catalog.execute(prepared, run);

    expect(result.output).toMatchObject({ ok: false, code: "limit-reached" });
    expect(String((result.output as { error: string }).error)).toContain("3 of 3");
    expect(creations[0]?.limit).toBe(3);
  });

  it("keeps the capability name as the tool name it offers", async () => {
    const { catalog, creations } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "workspace_create", args: { name: "Wire naming" } },
        run,
      ),
    );

    expect(prepared.name).toBe("workspace_create");
    expect(await catalog.execute(prepared, run)).toMatchObject({ ok: true, output: { ok: true } });
    expect(creations).toEqual([
      {
        organizationId: "org-1",
        name: "Wire naming",
        description: null,
        createdBy: "user-1",
        limit: null,
        audit: auditMatching({ actorType: "AGENT", actorUserId: "user-1" }),
      },
    ]);
  });

  it("asks the model for the workspace it acts on, and keeps only the request key for the run", () => {
    const definitions = catalogFor().catalog.definitions();
    const shapeOfDefinition = (name: string) => {
      const definition = definitions.find((candidate) => candidate.function.name === name);
      if (definition === undefined) throw new Error(`The catalog has no tool named ${name}.`);

      return fieldsOf(definition);
    };

    expect(shapeOfDefinition("doc_read")).toEqual(["workspaceId", "view", "limit", "cursor"]);
    expect(shapeOfDefinition("doc_append")).toEqual(["workspaceId", "block"]);
    expect(shapeOfDefinition("doc_replace")).toEqual(["workspaceId", "blockId", "block"]);
    expect(shapeOfDefinition("workspace_archive")).toEqual(["workspaceId"]);
    expect(shapeOfDefinition("workspace_move")).toEqual([
      "workspaceId",
      "status",
      "previousId",
      "nextId",
    ]);
    expect(shapeOfDefinition("workspace_update")).toEqual([
      "workspaceId",
      "name",
      "description",
      "status",
    ]);
  });

  it("renames a workspace for the agent, naming the person who asked", async () => {
    const { catalog, updates } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare(
        {
          id: "call-1",
          name: "workspace_update",
          args: { workspaceId: "ws-run", name: "Demo workspace v2" },
        },
        run,
      ),
    );

    const result = await catalog.execute(prepared, run);

    expect(result).toMatchObject({ ok: true, output: { ok: true, name: "Demo workspace v2" } });
    expect(updates).toEqual([
      {
        id: "ws-run",
        name: "Demo workspace v2",
        actorUserId: "user-1",
        audit: auditMatching({
          actorType: "AGENT",
          actorUserId: "user-1",
          runId: "run-1",
        }),
      },
    ]);
  });

  it("renames a thread for the agent, settling the title it names", async () => {
    const renamed: { id: string; title: string }[] = [];
    const threads = {
      findById: (id: string) =>
        Promise.resolve(
          id === "thread-1"
            ? {
                id,
                memberId: run.memberId,
                workspaceId: null,
                workspaceName: null,
                title: "New chat",
                branchedFromId: null,
                branchedFromMessageId: null,
                archivedAt: null,
                deletedAt: null,
                updatedAt: "2026-12-11T10:00:00.000Z",
              }
            : null,
        ),
      list: () => Promise.reject(new Error("not used")),
      create: () => Promise.reject(new Error("not used")),
      fork: () => Promise.reject(new Error("not used")),
      rename: (input: { id: string; title: string }) => {
        renamed.push(input);
        return Promise.resolve({
          id: input.id,
          memberId: run.memberId,
          workspaceId: null,
          workspaceName: null,
          title: input.title,
          branchedFromId: null,
          branchedFromMessageId: null,
          archivedAt: null,
          deletedAt: null,
          updatedAt: "2026-12-11T10:00:00.000Z",
        });
      },
      setArchived: () => Promise.reject(new Error("not used")),
      remove: () => Promise.reject(new Error("not used")),
    };
    const catalog = createToolCatalog({
      workspaces: absentPorts.workspaces,
      rooms: createInMemoryRoomOwner(),
      threads,
    });

    const prepared = preparedOf(
      await catalog.prepare(
        {
          id: "call-1",
          name: "chat_thread_rename",
          args: { threadId: "thread-1", title: "Invoicing" },
        },
        run,
      ),
    );

    const result = await catalog.execute(prepared, run);

    expect(result).toMatchObject({
      ok: true,
      output: { ok: true, thread: { title: "Invoicing" } },
    });
    expect(renamed).toEqual([{ id: "thread-1", title: "Invoicing" }]);
  });

  it("reads the row it authorized once, and the handler runs with that row", async () => {
    const reads: string[] = [];
    const updates: { id: string }[] = [];
    const catalog = createToolCatalog({
      workspaces: {
        ...absentPorts.workspaces,
        findById: (id) => {
          reads.push(id);
          return Promise.resolve({
            id,
            name: `Demo workspace ${reads.length}`,
            organizationId: run.organizationId,
            docRoomId: "doc-1",
            archived: false,
            permission: "edit" as const,
          });
        },
        update: (input) => {
          updates.push(input);
          return Promise.resolve({
            id: input.id,
            name: input.name ?? "Demo workspace",
            description: null,
            status: input.status ?? "PLANNING",
          });
        },
      },
      rooms: createInMemoryRoomOwner(),
    });

    const prepared = preparedOf(
      await catalog.prepare(
        {
          id: "call-1",
          name: "workspace_update",
          args: { workspaceId: "ws-run", name: "Renamed" },
        },
        run,
      ),
    );
    const result = await catalog.execute(prepared, run);

    expect(result.ok).toBe(true);
    expect(reads).toEqual(["ws-run"]);
    expect(updates).toHaveLength(1);
  });

  it("authorizes a commit as the approver, not with the row prepare saw", async () => {
    let record = {
      id: "ws-run",
      name: "Demo workspace",
      organizationId: run.organizationId,
      docRoomId: "doc-1",
      archived: false,
      permission: "edit" as const,
    };
    const catalog = createToolCatalog({
      workspaces: {
        ...absentPorts.workspaces,
        findById: () => Promise.resolve(record),
        setArchived: () => Promise.resolve(),
      },
      rooms: createInMemoryRoomOwner(),
    });
    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-run" } },
        run,
      ),
    );

    record = { ...record, organizationId: "another-org" };
    const result = await catalog.commit({ prepared, approverUserId: "user-2", run });

    expect(result).toMatchObject({ ok: false, output: { code: "forbidden" } });
  });

  it("sends the provider the capability's own schema, limits included", () => {
    const definition = catalogFor()
      .catalog.definitions()
      .find((candidate) => candidate.function.name === "canvas_create");
    const parameters = JSON.stringify(definition?.function.parameters);

    expect(parameters).toContain('"maxLength":10000');
    expect(parameters).toContain('"maxItems":50');
    expect(parameters).toContain('"pattern":"^(shape:)?[A-Za-z0-9_-]{1,120}$"');
    expect(parameters).toContain('"enum":["geo","text","note","arrow","line","draw"]');
  });

  it("reads the model-only view of a canvas write and stamps the replay key", async () => {
    const calls: ApplyInput[] = [];
    const catalog = createToolCatalog({
      workspaces: {
        findById: (id) =>
          Promise.resolve({
            id,
            name: "Demo workspace",
            organizationId: run.organizationId,
            docRoomId: "doc-1",
            archived: false,
            permission: "edit" as const,
          }),
        list: () => Promise.reject(new Error("The agent does not list organizations.")),
        countActive: () => Promise.resolve(0),
        createWithinLimit: () =>
          Promise.reject(new Error("The agent does not create workspaces here.")),
        restoreWithinLimit: () => Promise.reject(new Error("not expected")),
        remove: () => Promise.reject(new Error("not expected")),
        setArchived: () => Promise.resolve(),
        move: () => Promise.reject(new Error("The agent does not move here.")),
        update: () => Promise.reject(new Error("The agent does not rename in this test.")),
      },
      rooms: canvasRooms(calls),
    });

    const definition = catalog
      .definitions()
      .find((candidate) => candidate.function.name === "canvas_create");
    expect(definition).toBeDefined();
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(fieldsOf(definition!)).not.toContain("idempotencyKey");

    const prepared = preparedOf(
      await catalog.prepare(
        {
          id: "call-1",
          name: "canvas_create",
          args: { workspaceId: "ws-run", shapes: [{ type: "note", id: "card-1" }] },
        },
        run,
      ),
    );
    const result = await catalog.execute(prepared, run);

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      idempotencyKey: "run-1-call-1",
      room: { kind: "canvas", id: "ws-run", organizationId: "org-1" },
    });
  });

  it("reads the workspace the model names with the view", async () => {
    const { catalog } = catalogFor();

    const result = await catalog.execute(
      preparedOf(
        await catalog.prepare(
          {
            id: "call-1",
            name: "doc_read",
            args: { workspaceId: "ws-run", view: { kind: "outline" } },
          },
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
      name: "doc_append",
      args: { workspaceId: "ws-run", block: { kind: "paragraph", level: null, text: "Risks" } },
    };

    const first = preparedOf(await catalog.prepare(call, run));
    const retry = preparedOf(await catalog.prepare(call, run));

    expect(first.args.idempotencyKey).toBe(retry.args.idempotencyKey);

    const applied = await catalog.execute(first, run);
    const replayed = await catalog.execute(retry, run);

    expect(applied).toMatchObject({ ok: true, output: { ok: true, applied: 1 } });
    expect(replayed).toMatchObject({ ok: true, output: { ok: true, applied: 0 } });
  });

  it("reports a malformed argument as invalid input, not as a missing item", async () => {
    const { catalog } = catalogFor();

    const outcome = await catalog.prepare(
      { id: "call-1", name: "workspace_archive", args: {} },
      run,
    );

    expect(outcome.kind).toBe("refused");
    if (outcome.kind !== "refused") throw new Error("expected a refusal");
    expect(outcome.result).toMatchObject({ ok: false, output: { code: "invalid-input" } });
  });

  it("refuses to run a gated call through the ordinary path", async () => {
    const { catalog, archived } = catalogFor();

    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-run" } },
        run,
      ),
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
      await catalog.prepare(
        { id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-run" } },
        run,
      ),
    );

    const result = await catalog.commit({ prepared, approverUserId: "user-1", run });

    expect(result).toMatchObject({ ok: true, output: { ok: true, archived: true } });
    expect(archived()).toBe(true);
    expect(archivals[0]?.actorUserId).toBe("user-1");
  });

  it("refuses a commit the approver could not make themselves", async () => {
    const { catalog, archived } = catalogFor();
    const prepared = preparedOf(
      await catalog.prepare(
        { id: "call-1", name: "workspace_archive", args: { workspaceId: "ws-run" } },
        run,
      ),
    );

    const result = await catalog.commit({
      prepared: {
        ...prepared,
        args: { ...prepared.args, workspaceId: "another-org-workspace" },
      },
      approverUserId: "user-1",
      run,
    });

    expect(result).toMatchObject({ ok: false, output: { code: "forbidden" } });
    expect(String((result.output as { error: string }).error)).toContain("yourself");
    expect(archived()).toBe(false);
  });
});
