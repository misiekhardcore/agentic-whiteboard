import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadCanvas } from "./canvas-download";

function responseOf(status: number, body: BodyInit | null): Response {
  return new Response(body, { status });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("canvas downloads", () => {
  it("asks the canvas route for its descriptor and saves the browser-rendered SVG", async () => {
    const saved: { blob: Blob; filename: string }[] = [];
    let requestedUrl = "";
    let accept: string | null = null;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === "string") requestedUrl = input;
      else if (input instanceof URL) requestedUrl = input.href;
      else requestedUrl = input.url;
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
    });

    const outcome = await downloadCanvas({
      workspaceId: "ws-1",
      renderSvg: () => Promise.resolve('<svg id="export_1"></svg>'),
      save: (blob, filename) => {
        saved.push({ blob, filename });
      },
    });

    expect(requestedUrl).toBe("/api/workspaces/ws-1/export/canvas");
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
    vi.stubGlobal("fetch", () =>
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
    );

    const outcome = await downloadCanvas({
      workspaceId: "ws-1",
      renderSvg: () => Promise.resolve(null),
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
    vi.stubGlobal("fetch", () =>
      Promise.resolve(responseOf(403, JSON.stringify({ code: "forbidden", error: message }))),
    );

    const outcome = await downloadCanvas({
      workspaceId: "ws-1",
      save,
    });

    expect(outcome).toEqual({ state: "refused", message });
    expect(save).not.toHaveBeenCalled();
  });

  it("returns other refusals as failures without saving a file", async () => {
    const save = vi.fn();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        responseOf(503, JSON.stringify({ error: "The canvas is unavailable right now." })),
      ),
    );

    const outcome = await downloadCanvas({
      workspaceId: "ws-1",
      save,
    });

    expect(outcome).toEqual({ state: "failed", message: "The canvas is unavailable right now." });
    expect(save).not.toHaveBeenCalled();
  });
});
