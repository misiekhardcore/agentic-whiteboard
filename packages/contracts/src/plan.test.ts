import { describe, expect, it } from "vitest";

import { isPlan, PLAN_TOOL_NAME } from "./plan";

const valid = {
  title: "Billing plan",
  steps: [
    { title: "Read the document", status: "done" },
    { title: "Update billing", status: "running" },
  ],
};

describe("a plan", () => {
  it("names the tool that sets it", () => {
    expect(PLAN_TOOL_NAME).toBe("update_plan");
  });

  it("accepts a titled plan with at least one step and at most one running step", () => {
    expect(isPlan(valid)).toBe(true);
    expect(
      isPlan({
        title: "Empty work",
        steps: [{ title: "Wait", status: "pending" }],
      }),
    ).toBe(true);
  });

  it("rejects a plan with more than one running step", () => {
    expect(
      isPlan({
        title: "Bad plan",
        steps: [
          { title: "First", status: "running" },
          { title: "Second", status: "running" },
        ],
      }),
    ).toBe(false);
  });

  it("rejects a plan without a title or with no valid steps", () => {
    expect(isPlan({ title: "", steps: valid.steps })).toBe(false);
    expect(isPlan({ title: "No steps", steps: [] })).toBe(false);
    expect(isPlan({ title: "Bad status", steps: [{ title: "One", status: "started" }] })).toBe(
      false,
    );
    expect(isPlan(null)).toBe(false);
  });
});
