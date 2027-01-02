import { describe, expect, it, vi } from "vitest";

import { downloadExport, filenameFromDisposition, exportUrl } from "./export-download";

const disposition = 'attachment; filename="launch-plan-document.pdf"';

function responseOf(
  status: number,
  body: BodyInit | null,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, { status, headers });
}

describe("export downloads", () => {
  it("addresses the workspace's own surface", () => {
    expect(exportUrl("ws-1", "document")).toBe("/api/workspaces/ws-1/export/document");
    expect(exportUrl("ws 1", "canvas")).toBe("/api/workspaces/ws%201/export/canvas");
  });

  it("reads the file name the server chose", () => {
    expect(filenameFromDisposition(disposition)).toBe("launch-plan-document.pdf");
    expect(filenameFromDisposition("attachment; filename=launch-canvas.svg")).toBe(
      "launch-canvas.svg",
    );
    expect(filenameFromDisposition(null)).toBeNull();
    expect(filenameFromDisposition("inline")).toBeNull();
  });

  it("streams the PDF to the browser under the server's file name", async () => {
    let requestedUrl = "";
    let requestedInit: RequestInit | undefined;
    const send = (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === "string") requestedUrl = input;
      else if (input instanceof URL) requestedUrl = input.href;
      else requestedUrl = input.url;
      requestedInit = init;
      return Promise.resolve(
        responseOf(200, Uint8Array.from([1, 2, 3]), { "content-disposition": disposition }),
      );
    };
    const saved: { blob: Blob; filename: string }[] = [];
    const save = (blob: Blob, filename: string) => {
      saved.push({ blob, filename });
    };

    const outcome = await downloadExport({
      workspaceId: "ws-1",
      surface: "document",
      signal: new AbortController().signal,
      send,
      save,
    });

    expect(outcome).toEqual({ state: "downloaded", filename: "launch-plan-document.pdf" });
    expect(requestedUrl).toBe("/api/workspaces/ws-1/export/document");
    expect(requestedInit?.headers).toEqual({ accept: "application/pdf" });
    expect(requestedInit?.cache).toBe("no-store");
    expect(requestedInit?.signal).toBeInstanceOf(AbortSignal);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.filename).toBe("launch-plan-document.pdf");
    const blob = saved[0]?.blob;
    if (blob === undefined) throw new Error("expected a blob download");
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(Uint8Array.from([1, 2, 3]));
  });

  it("asks the canvas route for its descriptor and saves the browser-rendered SVG", async () => {
    const saved: { blob: Blob; filename: string }[] = [];
    let accept: string | null = null;
    const send = (_input: RequestInfo | URL, init?: RequestInit) => {
      accept = new Headers(init?.headers).get("accept");
      return Promise.resolve(
        responseOf(
          200,
          JSON.stringify({
            filename: "launch-plan-canvas.svg",
            title: "Launch plan",
            archived: false,
          }),
        ),
      );
    };

    const outcome = await downloadExport({
      workspaceId: "ws-1",
      surface: "canvas",
      renderSvg: () => Promise.resolve('<svg id="export_1"></svg>'),
      send,
      save: (blob, filename) => {
        saved.push({ blob, filename });
      },
    });

    expect(accept).toBe("application/json");
    expect(outcome).toEqual({ state: "downloaded", filename: "launch-plan-canvas.svg" });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.filename).toBe("launch-plan-canvas.svg");
    const blob = saved[0]?.blob;
    if (blob === undefined) throw new Error("expected an SVG download");
    expect(blob.type).toBe("image/svg+xml");
    const svg = await blob.text();
    expect(svg).toContain('<svg id="export_1"><title>Launch plan</title></svg>');
  });

  it("names an archived canvas in the rendered SVG", async () => {
    const saved: Blob[] = [];
    const outcome = await downloadExport({
      workspaceId: "ws-1",
      surface: "canvas",
      renderSvg: () => Promise.resolve(null),
      send: () =>
        Promise.resolve(
          responseOf(
            200,
            JSON.stringify({
              filename: "old-plan-canvas.svg",
              title: "Old <plan> & friends",
              archived: true,
            }),
          ),
        ),
      save: (blob) => {
        saved.push(blob);
      },
    });

    expect(outcome).toEqual({ state: "downloaded", filename: "old-plan-canvas.svg" });
    const blob = saved[0];
    if (blob === undefined) throw new Error("expected an SVG download");
    expect(await blob.text()).toContain(
      "<title>Old &lt;plan&gt; &amp; friends — Archived — read-only copy</title>",
    );
  });

  it("returns the capability's upgrade refusal without saving a file", async () => {
    const save = vi.fn();
    const message = "SVG export is not included in the Free plan. Upgrade to Pro to export SVGs.";

    const outcome = await downloadExport({
      workspaceId: "ws-1",
      surface: "canvas",
      send: () =>
        Promise.resolve(responseOf(403, JSON.stringify({ code: "forbidden", error: message }))),
      save,
    });

    expect(outcome).toEqual({ state: "refused", message });
    expect(save).not.toHaveBeenCalled();
  });

  it("returns other refusals as failures without saving a file", async () => {
    const save = vi.fn();

    const outcome = await downloadExport({
      workspaceId: "ws-1",
      surface: "canvas",
      send: () =>
        Promise.resolve(
          responseOf(503, JSON.stringify({ error: "The canvas is unavailable right now." })),
        ),
      save,
    });

    expect(outcome).toEqual({ state: "failed", message: "The canvas is unavailable right now." });
    expect(save).not.toHaveBeenCalled();
  });

  it("reports a cancelled render as cancelled, not as a failure", async () => {
    const controller = new AbortController();
    const send = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
        controller.abort();
      });
    });

    const outcome = await downloadExport({
      workspaceId: "ws-1",
      surface: "document",
      signal: controller.signal,
      send,
      save: vi.fn(),
    });

    expect(outcome).toEqual({ state: "cancelled" });
  });

  it("reports a connection failure as a failure", async () => {
    const outcome = await downloadExport({
      workspaceId: "ws-1",
      surface: "document",
      send: () => Promise.reject(new TypeError("fetch failed")),
      save: vi.fn(),
    });

    expect(outcome.state).toBe("failed");
  });
});
