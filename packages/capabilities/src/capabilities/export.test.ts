import type {
  Actor,
  CanvasContent,
  DocProjection,
  MediaStoragePort,
  RoomOwnerPort,
} from "@v2/contracts";
import { RoomOwnerError } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import { absentPorts } from "../absent-ports";
import type { BillingContext, BillingGateway, BillingRecords } from "../billing/types";
import type {
  CanvasExportInput,
  CapabilityContext,
  PdfDocumentInput,
  PlanId,
  SurfaceExporterPort,
  WorkspaceRecord,
} from "../index";
import { exportCanvas, exportDocument, invoke } from "../index";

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
  name: "Launch plan: Q1/Q2",
  organizationId: "org-1",
  docRoomId: "doc-1",
  canvasRoomId: "canvas-1",
  archived: false,
};

const documentContent: DocProjection = {
  blocks: [
    {
      id: "block-1",
      kind: "paragraph",
      level: null,
      text: "Secret document text",
      updatedBy: null,
      mediaId: null,
    },
  ],
  document: [
    {
      type: "paragraph",
      content: [{ type: "text", text: "Secret document text" }],
    },
  ],
};

const canvasContent: CanvasContent = {
  shapes: [
    {
      id: "shape:s0",
      typeName: "shape",
      type: "geo",
      x: 10,
      y: 20,
      rotation: 0,
      index: "a1",
      parentId: "page:page",
      isLocked: false,
      opacity: 1,
      meta: {},
      props: { w: 100, h: 50, geo: "rectangle", richText: { content: [] } },
    },
  ],
  bindings: [],
};

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

function recordsFor(planId: PlanId): BillingRecords {
  return {
    entitlement: { planId, seats: 1, periodStart: inDays(-10), periodEnd: inDays(20) },
    credits: { used: 0, reserved: 0 },
    subscription: null,
    paymentFailure: null,
    invoices: [],
  };
}

function billingFor(
  planId: "free" | "pro" | "team",
  ownerType: BillingContext["owner"]["ownerType"] = "person",
): BillingGateway {
  const context: BillingContext = {
    organization: {
      id: ownerType === "person" ? "user-1" : "org-1",
      name: "Ada",
      personal: ownerType === "person",
    },
    owner: { ownerType, ownerId: ownerType === "person" ? "user-1" : "org-1" },
    role: null,
    activeMembers: 1,
    memberId: "member-1",
  };

  return {
    context: () => Promise.resolve(context),
    records: () => Promise.resolve(recordsFor(planId)),
    checkout: () => Promise.reject(new Error("billing_checkout was not expected")),
    portal: () => Promise.reject(new Error("billing_portal was not expected")),
    reserveCredits: () => Promise.reject(new Error("run_reserve was not expected")),
    settleRun: () => Promise.reject(new Error("run_settle was not expected")),
  };
}

function exportStream(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(Uint8Array.from([1, 2, 3]));
      controller.close();
    },
  });
}

function exporter(overrides: Partial<SurfaceExporterPort> = {}): {
  port: SurfaceExporterPort;
  documents: PdfDocumentInput[];
} {
  const documents: PdfDocumentInput[] = [];
  const port: SurfaceExporterPort = {
    document: vi.fn((input: PdfDocumentInput) => {
      documents.push(input);
      return exportStream();
    }),
    canvas: vi.fn(() => Promise.resolve(exportStream())),
    ...overrides,
  };

  return { port, documents };
}

function context(
  options: {
    actor?: Actor;
    record?: WorkspaceRecord;
    planId?: "free" | "pro" | "team";
    ownerType?: BillingContext["owner"]["ownerType"];
    exporter?: SurfaceExporterPort;
    rooms?: RoomOwnerPort;
    media?: MediaStoragePort;
    mediaRows?: CapabilityContext["mediaRows"];
  } = {},
): CapabilityContext {
  const actor = options.actor ?? person;
  const record = options.record ?? workspace;

  return {
    actor,
    workspaces: {
      ...absentPorts.workspaces,
      findById: (id) => Promise.resolve(id === record.id ? record : null),
    },
    rooms:
      options.rooms ??
      createInMemoryRoomOwner({
        rooms: [
          {
            room: { kind: "doc", id: record.docRoomId, organizationId: record.organizationId },
            content: documentContent,
            revision: "rev-1",
          },
          {
            room: {
              kind: "canvas",
              id: record.canvasRoomId ?? record.id,
              organizationId: record.organizationId,
            },
            content: canvasContent,
            revision: "rev-1",
          },
        ],
      }),
    billing: billingFor(options.planId ?? "pro", options.ownerType ?? "person"),
    exporter: options.exporter ?? exporter().port,
    media: options.media,
    mediaRows: options.mediaRows,
  };
}

describe("export_document", () => {
  it("refuses the free plan with the upgrade path in the answer", async () => {
    const { port, documents } = exporter();

    const result = await invoke(exportDocument, context({ planId: "free", exporter: port }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("Free");
    expect(result.error).toContain("Upgrade to Pro");
    expect(documents).toEqual([]);
  });

  it("sends the document snapshot and the workspace to the renderer on a paid plan", async () => {
    const { port, documents } = exporter();

    const result = await invoke(exportDocument, context({ exporter: port }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({
      ok: true,
      filename: "launch-plan-q1-q2-document.pdf",
      contentType: "application/pdf",
    });
    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({
      title: workspace.name,
      archived: false,
      document: documentContent,
    });
    if (!result.ok) throw new Error("expected the export to succeed");
    expect(Array.from(new Uint8Array(await new Response(result.body).arrayBuffer()))).toEqual([
      1, 2, 3,
    ]);
  });

  it("names the archived state to the renderer so the file says it", async () => {
    const { port, documents } = exporter();

    const result = await invoke(
      exportDocument,
      context({ record: { ...workspace, archived: true }, exporter: port }),
      { workspaceId: "ws-1" },
    );

    expect(result.ok).toBe(true);
    expect(documents[0]?.archived).toBe(true);
  });

  it("refuses a reader outside the organization", async () => {
    const { port, documents } = exporter();

    const result = await invoke(exportDocument, context({ actor: outsider, exporter: port }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: false, code: "not-found" });
    expect(documents).toEqual([]);
  });

  it("refuses the agent and names the surface action", async () => {
    const { port, documents } = exporter();

    const result = await invoke(exportDocument, context({ actor: agent, exporter: port }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("Export as PDF");
    expect(documents).toEqual([]);
  });

  it("resolves an image only when the actor may read its media row", async () => {
    const storage: MediaStoragePort = {
      put: () => Promise.reject(new Error("put was not expected")),
      read: (key) =>
        Promise.resolve(
          key === "media-1"
            ? {
                body: new Response(Uint8Array.from([7, 8])).body ?? new ReadableStream(),
                contentType: "image/png",
              }
            : null,
        ),
      remove: () => Promise.reject(new Error("remove was not expected")),
    };
    const rows = new Map([
      [
        "media-1",
        {
          id: "media-1",
          uploadedByUserId: "user-1",
          organizationId: "org-1",
          contentType: "image/png",
          byteSize: 2,
          storageKey: "media-1",
        },
      ],
      [
        "media-2",
        {
          id: "media-2",
          uploadedByUserId: "user-2",
          organizationId: "org-2",
          contentType: "image/png",
          byteSize: 2,
          storageKey: "media-2",
        },
      ],
    ]);
    const { port, documents } = exporter();

    const result = await invoke(
      exportDocument,
      context({
        exporter: port,
        media: storage,
        mediaRows: {
          ...absentPorts.mediaRows,
          findById: (id) => Promise.resolve(rows.get(id) ?? null),
        },
      }),
      { workspaceId: "ws-1" },
    );

    expect(result.ok).toBe(true);
    const loader = documents[0]?.loadImage;
    if (loader === undefined) throw new Error("expected an image loader");
    expect(await loader("media-1")).toEqual({
      bytes: Uint8Array.from([7, 8]).buffer,
      contentType: "image/png",
    });
    expect(await loader("media-2")).toBeNull();
    expect(await loader("missing")).toBeNull();
  });

  it("refuses an unavailable document room instead of exporting nothing", async () => {
    const rooms: RoomOwnerPort = {
      snapshot: () => Promise.reject(new RoomOwnerError("unavailable", "down")),
      apply: () => Promise.reject(new Error("apply was not expected")),
      save: () => Promise.reject(new Error("save was not expected")),
      revoke: () => Promise.resolve(),
    };

    const result = await invoke(exportDocument, context({ rooms }), { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
  });
});

describe("export_canvas", () => {
  it("sends only the canvas snapshot to the SVG renderer", async () => {
    const documents: unknown[] = [];
    const canvases: unknown[] = [];
    const port: SurfaceExporterPort = {
      document: vi.fn((input: PdfDocumentInput) => {
        documents.push(input);
        return exportStream();
      }),
      canvas: vi.fn((input: CanvasExportInput) => {
        canvases.push(input);
        return Promise.resolve(exportStream());
      }),
    };

    const result = await invoke(
      exportCanvas,
      context({ exporter: port, ownerType: "organization", planId: "team" }),
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({
      ok: true,
      filename: "launch-plan-q1-q2-canvas.svg",
      contentType: "image/svg+xml",
    });
    expect(documents).toEqual([]);
    expect(canvases).toHaveLength(1);
    expect(canvases[0]).toMatchObject({
      title: workspace.name,
      archived: false,
      canvas: canvasContent,
    });
    expect(canvases[0]).not.toHaveProperty("loadImage");
    expect(JSON.stringify(canvases[0])).not.toContain("Secret document text");
  });

  it("refuses when the canvas renderer fails", async () => {
    const port: SurfaceExporterPort = {
      document: () => exportStream(),
      canvas: () => Promise.reject(new Error("render failed")),
    };

    const result = await invoke(
      exportCanvas,
      context({ exporter: port, ownerType: "organization", planId: "team" }),
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toBe("The canvas could not be exported right now.");
  });

  it("refuses the free organization plan and names the organization upgrade", async () => {
    const result = await invoke(
      exportCanvas,
      context({
        ownerType: "organization",
        planId: "free",
        actor: { ...person, organizationId: "org-1" },
      }),
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected a refusal");
    expect(result.error).toContain("SVG export");
    expect(result.error).toContain("Upgrade to Team");
  });

  it("refuses a canvas snapshot with no readable shapes", async () => {
    const rooms = createInMemoryRoomOwner({
      rooms: [
        {
          room: {
            kind: "canvas",
            id: workspace.canvasRoomId ?? workspace.id,
            organizationId: workspace.organizationId,
          },
          content: { shapes: "not-shapes" },
          revision: "rev-1",
        },
      ],
    });

    const result = await invoke(exportCanvas, context({ rooms }), { workspaceId: "ws-1" });

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
  });
});
