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
