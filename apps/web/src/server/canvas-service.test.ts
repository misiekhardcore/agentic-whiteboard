import { describe, expect, it } from "vitest";

import { probeCanvasService, resolveCanvasService } from "./canvas-service";

describe("resolveCanvasService", () => {
  it("answers null when the deployment has no canvas address", () => {
    expect(resolveCanvasService({})).toBeNull();
  });

  it("answers null when the address has no secret to sign with", () => {
    expect(resolveCanvasService({ CANVAS_SERVICE_URL: "ws://canvas:3104" })).toBeNull();
  });

  it("trims the address it hands back", () => {
    expect(
      resolveCanvasService({
        CANVAS_SERVICE_URL: " ws://canvas:3104 ",
        CANVAS_SERVICE_SECRET: " secret ",
      }),
    ).toEqual({
      wsUrl: "ws://canvas:3104",
      httpUrl: "http://canvas:3104",
      secret: "secret",
    });
  });

  it("derives the internal address from the socket address", () => {
    expect(
      resolveCanvasService({
        CANVAS_SERVICE_URL: "ws://canvas:3104",
        CANVAS_SERVICE_SECRET: "secret",
      }),
    ).toEqual({
      wsUrl: "ws://canvas:3104",
      httpUrl: "http://canvas:3104",
      secret: "secret",
    });
  });
});

describe("probeCanvasService", () => {
  it("reports false when the deployment has no canvas service", async () => {
    expect(await probeCanvasService(null)).toBe(false);
  });

  it("reports false when the service does not answer", async () => {
    const service = {
      wsUrl: "ws://127.0.0.1:1",
      httpUrl: "http://127.0.0.1:1",
      secret: "secret",
    };

    expect(await probeCanvasService(service, () => Promise.reject(new Error("ECONNREFUSED")))).toBe(
      false,
    );
  });

  it("reports false when the service answers with an error status", async () => {
    const service = {
      wsUrl: "ws://127.0.0.1:3104",
      httpUrl: "http://127.0.0.1:3104",
      secret: "secret",
    };

    expect(
      await probeCanvasService(service, () => Promise.resolve(new Response(null, { status: 503 }))),
    ).toBe(false);
  });

  it("reports true only when the health door answers ok", async () => {
    const service = {
      wsUrl: "ws://127.0.0.1:3104",
      httpUrl: "http://127.0.0.1:3104",
      secret: "secret",
    };

    expect(
      await probeCanvasService(service, () => Promise.resolve(new Response("{}", { status: 200 }))),
    ).toBe(true);
  });
});
