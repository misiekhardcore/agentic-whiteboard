import { afterEach, describe, expect, it, vi } from "vitest";

import { canvasTokenRequest, docTokenRequest } from "./endpoints";

function urlOf(input: string | URL | Request): string {
  if (typeof input === "string") return input;
  return input instanceof URL ? input.href : input.url;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("content token endpoints", () => {
  it("asks the workspace doc token route for a member", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL | Request) => {
      urls.push(urlOf(input));
      return Promise.resolve(Response.json({}));
    });

    await docTokenRequest({
      kind: "workspace",
      workspaceId: "ws 1",
      permission: "edit",
      archived: false,
    })();

    expect(urls).toEqual(["/api/doc/ws%201/token"]);
  });

  it("asks the share canvas token route for a shared view", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL | Request) => {
      urls.push(urlOf(input));
      return Promise.resolve(Response.json({}));
    });

    await canvasTokenRequest({ kind: "share", workspaceId: "ws-1", token: "tok 1" })();

    expect(urls).toEqual(["/api/share/tok%201/canvas/token"]);
  });

  it("asks the workspace canvas token route for a member", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL | Request) => {
      urls.push(urlOf(input));
      return Promise.resolve(Response.json({}));
    });

    await canvasTokenRequest({
      kind: "workspace",
      workspaceId: "ws 1",
      permission: "edit",
      archived: false,
    })();

    expect(urls).toEqual(["/api/workspaces/ws%201/canvas/token"]);
  });
});
