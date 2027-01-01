import type { Actor, DocProjection, RoomOwnerPort } from "@v2/contracts";
import { RoomOwnerError } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it } from "vitest";

import { absentPorts } from "../absent-ports";
import { docRead, invoke } from "../index";
import type { CapabilityContext, WorkspaceRecord } from "../index";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const outsider: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-2",
  organizationId: "org-2",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  userId: "user-1",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Product brief",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
};

const projection: DocProjection = {
  blocks: [
    {
      id: "block-1",
      kind: "paragraph",
      level: null,
      text: "Product brief",
      updatedBy: null,
      mediaId: null,
    },
    { id: "block-2", kind: "heading", level: 2, text: "Risks", updatedBy: null, mediaId: null },
    {
      id: "block-3",
      kind: "paragraph",
      level: null,
      text: "Budget and delivery risks",
      updatedBy: null,
      mediaId: null,
    },
  ],
};

function context(actor: Actor, rooms?: RoomOwnerPort): CapabilityContext {
  return {
    actor,
    workspaces: {
      ...absentPorts.workspaces,
      findById: (id) => Promise.resolve(id === workspace.id ? workspace : null),
    },
    rooms:
      rooms ??
      createInMemoryRoomOwner({
        rooms: [
          {
            room: {
              kind: "doc",
              id: workspace.docRoomId,
              organizationId: workspace.organizationId,
            },
            content: projection,
            revision: "rev-4",
          },
        ],
      }),
  };
}

const longProjection: DocProjection = {
  blocks: Array.from({ length: 5 }, (_, index) => ({
    id: `block-${index + 1}`,
    kind: "paragraph" as const,
    level: null,
    text: `Paragraph ${index + 1}`,
    updatedBy: null,
    mediaId: null,
  })),
};

function withProjection(content: DocProjection): CapabilityContext {
  return {
    ...context(person),
    rooms: createInMemoryRoomOwner({
      rooms: [
        {
          room: { kind: "doc", id: workspace.docRoomId, organizationId: workspace.organizationId },
          content,
          revision: "rev-4",
        },
      ],
    }),
  };
}

describe("doc_read", () => {
  it("returns the outline with the room's revision", async () => {
    const result = await invoke(docRead, context(person), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
    });

    expect(result).toMatchObject({
      ok: true,
      revision: "rev-4",
      blocks: projection.blocks,
      nextCursor: null,
      total: 3,
    });
  });

  it("returns a range addressed by block identity", async () => {
    const result = await invoke(docRead, context(person), {
      workspaceId: "ws-1",
      view: { kind: "range", fromBlockId: "block-2", toBlockId: "block-3" },
    });

    expect(result).toMatchObject({
      ok: true,
      blocks: [{ id: "block-2" }, { id: "block-3" }],
    });
  });

  it("refuses a range whose block is no longer in the document", async () => {
    const result = await invoke(docRead, context(person), {
      workspaceId: "ws-1",
      view: { kind: "range", fromBlockId: "block-missing", toBlockId: "block-3" },
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("searches block text case-insensitively", async () => {
    const result = await invoke(docRead, context(person), {
      workspaceId: "ws-1",
      view: { kind: "search", query: "RISK" },
    });

    expect(result).toMatchObject({ ok: true, blocks: [{ id: "block-2" }, { id: "block-3" }] });
  });

  it("returns one page of the outline and the cursor for the rest", async () => {
    const result = await invoke(docRead, withProjection(longProjection), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
      limit: 2,
    });

    expect(result).toMatchObject({
      ok: true,
      total: 5,
      nextCursor: "block-2",
      blocks: [{ id: "block-1" }, { id: "block-2" }],
    });
  });

  it("continues the outline from its cursor", async () => {
    const result = await invoke(docRead, withProjection(longProjection), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
      limit: 2,
      cursor: "block-2",
    });

    expect(result).toMatchObject({
      ok: true,
      total: 5,
      nextCursor: "block-4",
      blocks: [{ id: "block-3" }, { id: "block-4" }],
    });
  });

  it("refuses a page cursor the document no longer has", async () => {
    const result = await invoke(docRead, withProjection(longProjection), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
      cursor: "block-gone",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("refuses a page larger than one read may ask for", async () => {
    const result = await invoke(docRead, withProjection(longProjection), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
      limit: 101,
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("lets an agent read the same document", async () => {
    const result = await invoke(docRead, context(agent), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
    });

    expect(result).toMatchObject({ ok: true, revision: "rev-4" });
  });

  it("refuses a reader from another organization", async () => {
    const result = await invoke(docRead, context(outsider), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });

  it("reports an unreachable room owner as unavailable", async () => {
    const unavailable: RoomOwnerPort = {
      snapshot: () => Promise.reject(new RoomOwnerError("not-found", "No room")),
      apply: () => Promise.reject(new RoomOwnerError("unavailable", "No room")),
      save: () => Promise.resolve({ revision: "rev-1" }),
      revoke: () => Promise.resolve(),
    };

    const result = await invoke(docRead, context(person, unavailable), {
      workspaceId: "ws-1",
      view: { kind: "outline" },
    });

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
  });
});
