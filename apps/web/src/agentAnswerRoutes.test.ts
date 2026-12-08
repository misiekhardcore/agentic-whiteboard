import { AGENT_ANSWERS } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

import { routes } from "./routes";

const storedPaths = new Set(
  Object.values(routes).flatMap((value) => (typeof value === "string" ? [value] : [])),
);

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
