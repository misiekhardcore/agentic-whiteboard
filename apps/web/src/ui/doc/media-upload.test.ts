import { describe, expect, it } from "vitest";

import { mediaUrl, uploadImage } from "./media-upload";

const png = (): Uint8Array<ArrayBuffer> =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function file(): File {
  return new File([png()], "screenshot.png", { type: "image/png" });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

describe("uploading an image from the editor", () => {
  it("posts the file with the workspace it was dropped on", async () => {
    const calls: Request[] = [];
    const send: typeof globalThis.fetch = (input, init) => {
      const url = urlOf(input);
      calls.push(new Request(new URL(url, "http://localhost"), init));
      return Promise.resolve(Response.json({ id: "media-1" }, { status: 201 }));
    };

    const result = await uploadImage({ file: file(), workspaceId: "ws-1", send });

    expect(result).toEqual({ ok: true, id: "media-1", url: "/api/media/media-1" });

    const form = await calls[0]?.formData();
    expect(calls[0]?.method).toBe("POST");
    expect(form?.get("workspaceId")).toBe("ws-1");
    const uploaded = form?.get("file");
    expect(uploaded instanceof File ? uploaded.name : null).toBe("screenshot.png");
  });

  it("keeps the server's sentence when the upload is refused", async () => {
    const result = await uploadImage({
      file: file(),
      workspaceId: "ws-1",
      send: () =>
        Promise.resolve(
          Response.json({ error: "That image is larger than 10 MB." }, { status: 413 }),
        ),
    });

    expect(result).toEqual({ ok: false, error: "That image is larger than 10 MB." });
  });

  it("names the connection when the request never reaches the app", async () => {
    const result = await uploadImage({
      file: file(),
      workspaceId: "ws-1",
      send: () => Promise.reject(new TypeError("offline")),
    });

    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected the upload to fail");
    expect(result.error).toContain("Check the connection");
  });

  it("refuses an answer that names no stored file", async () => {
    const result = await uploadImage({
      file: file(),
      workspaceId: "ws-1",
      send: () => Promise.resolve(Response.json({}, { status: 201 })),
    });

    expect(result).toEqual({ ok: false, error: "The image could not be uploaded." });
  });

  it("builds one address for every stored image", () => {
    expect(mediaUrl("media-1")).toBe("/api/media/media-1");
  });
});
