import { AGENT_ANSWERS } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { routes } from "./routes";

/** Every in-app path the route table stores. */
const storedPaths = new Set(
  Object.values(routes).flatMap((value) => (typeof value === "string" ? [value] : [])),
);

/**
 * The agent's answers are content versioned with the routes: an answer that
 * names a page the app no longer serves is a broken link, so moving a settings
 * path without its answer fails here instead of sending somebody to a 404.
 */
describe("the routes the agent's answers name", () => {
  it("sends every answer to a page the app stores", () => {
    const paths = Object.values(AGENT_ANSWERS).flatMap(
      (answer) => answer.match(/\/dashboard\/[a-z/]+/g) ?? [],
    );

    expect(paths.length).toBeGreaterThan(0);

    for (const path of paths) {
      expect(storedPaths).toContain(path);
    }
  });
});
