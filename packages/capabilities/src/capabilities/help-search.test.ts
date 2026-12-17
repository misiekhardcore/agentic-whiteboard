import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import type { CapabilityContext, HelpPassageRecord } from "../context";
import { invoke } from "../invoke";

import { helpSearch, HELP_RESULT_LIMIT, HELP_SIMILARITY_FLOOR } from "./help-search";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  requestedByUserId: "user-1",
};

function passage(id: string, score: number): HelpPassageRecord {
  return {
    id,
    title: `Page ${id}`,
    content: `A help passage about credits, written for ${id}.`,
    url: `/help/credits#passage-${id}`,
    score,
  };
}

function context(
  actor: Actor,
  rows: HelpPassageRecord[] | Error,
): CapabilityContext & {
  calls: unknown[];
} {
  const calls: unknown[] = [];
  return {
    actor,
    calls,
    help: {
      search: (input) => {
        calls.push(input);
        if (rows instanceof Error) return Promise.reject(rows);
        return Promise.resolve(rows);
      },
    },
  };
}

describe("the help.search capability", () => {
  it("is a read that admits both a person and an agent", async () => {
    for (const actor of [person, agent]) {
      const ctx = context(actor, [passage("a", 0.9)]);
      const result = await invoke(helpSearch, ctx, { query: "How do credits work?" });

      expect(result).toMatchObject({ ok: true });
      expect(helpSearch.changes).toBeUndefined();
      expect(helpSearch.approval).toBeUndefined();
      expect(ctx.calls).toEqual([
        { query: "How do credits work?", limit: HELP_RESULT_LIMIT, floor: HELP_SIMILARITY_FLOOR },
      ]);
    }
  });

  it("returns the passages the help port gives, in its order", async () => {
    const rows = [
      passage("two", 0.99),
      passage("six", 0.95),
      passage("four", 0.8),
      passage("three", 0.7),
      passage("five", 0.6),
    ];
    const ctx = context(person, rows);

    const result = await invoke(helpSearch, ctx, { query: "credits" });

    expect(result).toMatchObject({ ok: true });
    if (!result.ok) throw new Error("expected passages");
    expect(result.passages.map((entry) => entry.id)).toEqual([
      "two",
      "six",
      "four",
      "three",
      "five",
    ]);
    expect(result.passages[0]).toMatchObject({
      id: "two",
      title: "Page two",
      url: "/help/credits#passage-two",
      score: 0.99,
    });
    expect(result.passages[0]?.excerpt).toContain("A help passage about credits");
  });

  it("returns an empty list when the port finds no passage", async () => {
    const ctx = context(person, []);
    const result = await invoke(helpSearch, ctx, { query: "unknown thing" });

    expect(result).toEqual({ ok: true, passages: [] });
  });

  it("answers unavailable when the help index cannot be reached", async () => {
    const ctx = context(person, new Error("no index"));
    const result = await invoke(helpSearch, ctx, { query: "credits" });

    expect(result).toMatchObject({ ok: false, code: "unavailable" });
  });

  it("refuses an empty query as invalid input", async () => {
    const ctx = context(person, []);
    const result = await invoke(helpSearch, ctx, { query: "   " });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(ctx.calls).toEqual([]);
  });

  it("keeps the floor and the result limit as separate controls", () => {
    expect(HELP_RESULT_LIMIT).toBe(5);
    expect(HELP_SIMILARITY_FLOOR).toBeGreaterThan(0);
    expect(HELP_SIMILARITY_FLOOR).toBeLessThan(1);
  });
});
