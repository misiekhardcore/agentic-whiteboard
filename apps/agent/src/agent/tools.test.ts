import type { ApplyInput, RoomOwnerPort } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createToolCatalog } from "./tools";
import type { AgentRunContext } from "./tools";

const run: AgentRunContext = {
  runId: "run-1",
  conversationId: "workspace:ws-run:user:user-1",
  messageId: "message-1",
  workspaceId: "ws-run",
  accountId: "account-1",
  requestedByUserId: "user-1",
};

const brief = {
  blocks: [
    {
      id: "block-1",
      kind: "paragraph",
      level: null,
      text: "Release codename is NIGHTJAR-7.",
      updatedBy: null,
    },
  ],
};

function catalogFor(onLookup: (id: string) => void = () => undefined) {
  return createToolCatalog({
    workspaces: {
      findById: (id) => {
        onLookup(id);

        return Promise.resolve(
          id === run.workspaceId
            ? {
                id,
                name: "Demo workspace",
                accountId: run.accountId,
                docRoomId: "doc-1",
                archived: false,
              }
            : null,
        );
      },
      listForAccount: () => Promise.reject(new Error("The agent does not list accounts.")),
      create: () => Promise.reject(new Error("The agent does not create workspaces.")),
    },
    rooms: createInMemoryRoomOwner({
      rooms: [
        {
          room: { kind: "doc", id: "doc-1", accountId: run.accountId },
          content: brief,
        },
      ],
    }),
  });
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
    actionState: () => Promise.resolve({ applied: false, revision: 1 }),
  };
}

describe("the agent's tool catalog", () => {
  it("does not ask the model for a workspace the run already names", () => {
    const docRead = catalogFor()
      .definitions()
      .find((definition) => definition.name === "doc.read");

    expect(docRead).toBeDefined();
    const schema = docRead!.schema as unknown as z.ZodObject<z.ZodRawShape>;

    expect(Object.keys(schema.shape)).toContain("view");
    expect(Object.keys(schema.shape)).not.toContain("workspaceId");
  });

  it("stamps the replay key from the run and the call, not from the model", async () => {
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
      },
      rooms: canvasRooms(calls),
    });

    const definition = catalog
      .definitions()
      .find((candidate) => candidate.name === "canvas.create");
    expect(definition).toBeDefined();
    expect(Object.keys((definition!.schema as z.ZodObject<z.ZodRawShape>).shape)).not.toContain(
      "idempotencyKey",
    );

    const result = await catalog.execute(
      { id: "call-1", name: "canvas.create", args: { shapes: [{ type: "note", id: "card-1" }] } },
      run,
    );

    expect(result.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      idempotencyKey: "run-1-call-1",
      room: { kind: "canvas", id: "ws-run", accountId: "account-1" },
    });
  });

  it("reads the run's workspace when the model supplies only the view", async () => {
    const looked: string[] = [];
    const catalog = catalogFor((id) => looked.push(id));

    const result = await catalog.execute(
      { id: "call-1", name: "doc.read", args: { view: { kind: "outline" } } },
      run,
    );

    expect(looked).toEqual(["ws-run"]);
    expect(result.ok).toBe(true);
    expect(result.output).toEqual({
      ok: true,
      revision: "rev-1",
      blocks: brief.blocks,
    });
  });
});
