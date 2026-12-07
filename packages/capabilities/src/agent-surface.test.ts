import { describe, expect, it } from "vitest";

import { GUIDANCE_FAMILIES } from "./guidance";
import { HUMAN_ONLY_REASONS } from "./human-only";
import { capabilities } from "./registry";

const treated = capabilities.filter(
  (capability) => capability.guidance !== undefined || capability.humanOnly !== undefined,
);

/**
 * Every capability is a tool, and every capability is reachable by both a person
 * and the agent. What differs is the treatment: the agent acts, says a guidance
 * record back as one ordinary message, or names the control and stops. There is
 * no `callers` list to fall back on, so the declaration is the whole decision —
 * and a treatment never carries an approval, because nothing is performed.
 */
describe("how the agent treats every capability", () => {
  it("declares at most one treatment", () => {
    for (const capability of capabilities) {
      expect(
        capability.guidance !== undefined && capability.humanOnly !== undefined,
        capability.name,
      ).toBe(false);
    }
  });

  it("answers every account-owned capability instead of acting", () => {
    // The account-owned families are named by their prefix: a new billing,
    // organization or member capability must carry the record the agent answers
    // with. The prefix stands in for "who owns the action", which `callers`
    // used to say.
    const accountOwned = capabilities.filter((capability) =>
      /^(billing|organization|member)\./.test(capability.name),
    );

    expect(accountOwned.length).toBeGreaterThan(0);

    for (const capability of accountOwned) {
      expect(capability.guidance, capability.name).toBeDefined();
    }
  });

  it("never gives a treatment an approval", () => {
    // An approval is a person answering for a call the agent can make. A
    // guidance or human-only capability performs nothing, so it has nothing to
    // approve.
    for (const capability of treated) {
      expect(capability.approval, capability.name).toBeUndefined();
    }
  });

  it("declares an approval only on a write", () => {
    for (const capability of capabilities.filter((candidate) => candidate.approval !== undefined)) {
      expect(capability.effect, capability.name).toBe("write");
    }
  });

  it("names a closed family on every guidance record", () => {
    for (const capability of capabilities.filter((candidate) => candidate.guidance !== undefined)) {
      expect(GUIDANCE_FAMILIES, capability.name).toContain(capability.guidance?.family);
    }
  });

  it("records why a human-only capability stops", () => {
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
    // ship as a guidance answer or as a gate.
    expect(HUMAN_ONLY_REASONS["chat-threads"].length).toBeGreaterThan(0);
    expect(capabilities.map((capability) => capability.name)).not.toContain("chat.thread");
    expect(GUIDANCE_FAMILIES).not.toContain("chat-threads");
  });
});
