import { describe, expect, it } from "vitest";

import { GUIDANCE_FAMILIES } from "./guidance";
import { HUMAN_ONLY_REASONS } from "./human-only";
import { capabilities } from "./registry";

const guidanceCapabilities = capabilities.filter((capability) => capability.guidance !== undefined);

/**
 * The agent's surface is the registry's, so a capability that says nothing
 * about how the agent treats it is a build failure rather than an implicit
 * "the model cannot reach it". The three outcomes are: the agent may call it,
 * the agent answers with a guidance record, or the agent names the control and
 * stops because the capability is human-only.
 */
describe("how the agent treats every capability", () => {
  it("is one of the three outcomes, never silence", () => {
    const silent = capabilities
      .filter(
        (capability) =>
          !capability.callers.includes("agent") &&
          capability.guidance === undefined &&
          capability.humanOnly === undefined,
      )
      .map((capability) => capability.name);

    expect(silent).toEqual([]);
  });

  it("declares at most one outcome", () => {
    for (const capability of capabilities) {
      expect(
        capability.guidance !== undefined && capability.humanOnly !== undefined,
        capability.name,
      ).toBe(false);
    }
  });

  it("keeps a guidance capability out of the agent's reach", () => {
    for (const capability of guidanceCapabilities) {
      expect(capability.callers, capability.name).toEqual(["human"]);
      expect(capability.tool, capability.name).toBeUndefined();
    }
  });

  it("names a closed family on every guidance record", () => {
    for (const capability of guidanceCapabilities) {
      expect(GUIDANCE_FAMILIES, capability.name).toContain(capability.guidance?.family);
    }
  });

  it("records why a human-only capability gets no card", () => {
    for (const capability of capabilities.filter(
      (candidate) => candidate.humanOnly !== undefined,
    )) {
      expect(Object.keys(HUMAN_ONLY_REASONS), capability.name).toContain(
        capability.humanOnly?.reason,
      );
    }
  });

  it("records the chat-thread family as human-only before its capability lands", () => {
    // #128 adds the chat-thread capabilities and declares them with this
    // reason; the kind and its reason are recorded now so the first one cannot
    // ship as a guidance card or as a gate.
    expect(HUMAN_ONLY_REASONS["chat-threads"].length).toBeGreaterThan(0);
    expect(capabilities.map((capability) => capability.name)).not.toContain("chat.thread");
    expect(GUIDANCE_FAMILIES).not.toContain("chat-threads");
  });
});
