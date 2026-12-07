import { guidanceRecords } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { routes } from "./routes";

/** Every in-app path the route table stores. */
const storedPaths = new Set(
  Object.values(routes).flatMap((value) => (typeof value === "string" ? [value] : [])),
);

/**
 * Guidance is content versioned with the routes: a card that names a page the
 * app no longer serves is a broken link, so moving a settings path without its
 * record fails here instead of sending somebody to a 404.
 */
describe("guidance routes", () => {
  it("sends every card to a page the app stores", () => {
    const records = guidanceRecords();

    expect(records.length).toBeGreaterThan(0);

    for (const { name, record } of records) {
      expect(storedPaths, name).toContain(record.route);
    }
  });
});
