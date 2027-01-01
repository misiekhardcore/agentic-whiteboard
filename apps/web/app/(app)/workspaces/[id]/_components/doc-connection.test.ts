import { afterEach, describe, expect, it, vi } from "vitest";

import { requestDocConnection } from "./doc-connection";

const connection = {
  url: "ws://doc.test",
  token: "secret",
  documentName: "doc-ws-1",
  readOnly: false,
  expiresAt: 123,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("requestDocConnection", () => {
  it("asks the typed document token route for the workspace", async () => {
    let seenUrl = "";
    vi.stubGlobal("fetch", (input: string | URL | Request) => {
      if (typeof input === "string") seenUrl = input;
      else if (input instanceof URL) seenUrl = input.href;
      else seenUrl = input.url;
      return Promise.resolve(Response.json(connection));
    });

    await expect(
      requestDocConnection({
        kind: "workspace",
        workspaceId: "ws 1",
        permission: "edit",
        archived: false,
      }),
    ).resolves.toEqual(connection);
    expect(seenUrl).toBe("/api/doc/ws%201/token");
  });

  it("asks the typed share document token route when given a share token", async () => {
    let seenUrl = "";
    vi.stubGlobal("fetch", (input: string | URL | Request) => {
      if (typeof input === "string") seenUrl = input;
      else if (input instanceof URL) seenUrl = input.href;
      else seenUrl = input.url;
      return Promise.resolve(Response.json({ ...connection, readOnly: true }));
    });

    await expect(
      requestDocConnection({ kind: "share", workspaceId: "ws-1", token: "tok 1" }),
    ).resolves.toMatchObject({ readOnly: true });
    expect(seenUrl).toBe("/api/share/tok%201/doc/token");
  });

  it("throws the status when the document token route refuses", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(Response.json({ error: "Sign in." }, { status: 401 })),
    );

    await expect(
      requestDocConnection({
        kind: "workspace",
        workspaceId: "ws-1",
        permission: "edit",
        archived: false,
      }),
    ).rejects.toThrow("status 401");
  });

  it("throws when the document token answer is incomplete", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ url: "ws://doc.test" })));

    await expect(
      requestDocConnection({
        kind: "workspace",
        workspaceId: "ws-1",
        permission: "edit",
        archived: false,
      }),
    ).rejects.toThrow("response was incomplete");
  });
});
