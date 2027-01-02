import { afterEach, describe, expect, it, vi } from "vitest";

import { downloadDocument, filenameFromDisposition } from "./document-download";

const disposition = 'attachment; filename="launch-plan-document.pdf"';

function responseOf(
  status: number,
  body: BodyInit | null,
  headers: Record<string, string> = {},
): Response {
  return new Response(body, { status, headers });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("document downloads", () => {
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
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      if (typeof input === "string") requestedUrl = input;
      else if (input instanceof URL) requestedUrl = input.href;
      else requestedUrl = input.url;
      requestedInit = init;
      return Promise.resolve(
        responseOf(200, Uint8Array.from([1, 2, 3]), { "content-disposition": disposition }),
      );
    });
    const saved: { blob: Blob; filename: string }[] = [];
    const save = (blob: Blob, filename: string) => {
      saved.push({ blob, filename });
    };

    const outcome = await downloadDocument({
      workspaceId: "ws-1",
      signal: new AbortController().signal,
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

  it("reports a cancelled render as cancelled, not as a failure", async () => {
    const controller = new AbortController();
    vi.stubGlobal("fetch", (_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
        controller.abort();
      });
    });

    const outcome = await downloadDocument({
      workspaceId: "ws-1",
      signal: controller.signal,
      save: vi.fn(),
    });

    expect(outcome).toEqual({ state: "cancelled" });
  });

  it("reports a connection failure as a failure", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));

    const outcome = await downloadDocument({
      workspaceId: "ws-1",
      save: vi.fn(),
    });

    expect(outcome.state).toBe("failed");
  });
});
