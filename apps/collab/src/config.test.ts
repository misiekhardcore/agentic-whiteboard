import { describe, expect, it } from "vitest";

import { resolveCanvasServiceConfig, resolveDocServiceConfig } from "./config";

describe("the document room owner's configuration", () => {
  const complete = { DATABASE_URL: "postgresql://localhost/doc", DOC_SERVICE_SECRET: "secret" };

  it("refuses to start without the database or the secret", () => {
    expect(() => resolveDocServiceConfig({ DOC_SERVICE_SECRET: "secret" })).toThrow(/DATABASE_URL/);
    expect(() => resolveDocServiceConfig({ DATABASE_URL: "postgresql://localhost/doc" })).toThrow(
      /DOC_SERVICE_SECRET/,
    );
    expect(() => resolveDocServiceConfig({ ...complete, DOC_SERVICE_SECRET: "  " })).toThrow(
      /DOC_SERVICE_SECRET/,
    );
  });

  it("reads a blank as absent and fills the defaults", () => {
    const config = resolveDocServiceConfig({
      ...complete,
      DOC_PORT: " ",
      DOC_LEASE_SECONDS: "",
    });

    expect(config.port).toBe(3003);
    expect(config.leaseSeconds).toBe(30);
    expect(config.instanceId).toContain(":");
  });

  it("refuses a port that is not a whole number in range", () => {
    expect(() => resolveDocServiceConfig({ ...complete, DOC_PORT: "0" })).toThrow(/DOC_PORT/);
    expect(() => resolveDocServiceConfig({ ...complete, DOC_PORT: "3003.5" })).toThrow(/DOC_PORT/);
  });
});

describe("the canvas room owner's configuration", () => {
  it("refuses to start without its secret", () => {
    expect(() => resolveCanvasServiceConfig({})).toThrow(/CANVAS_SERVICE_SECRET/);
    expect(resolveCanvasServiceConfig({ CANVAS_SERVICE_SECRET: "secret" }).port).toBe(3004);
  });
});
