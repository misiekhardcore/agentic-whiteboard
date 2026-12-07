import { describe, expect, it } from "vitest";

import { guidanceReason, GUIDANCE_FAMILIES, GUIDANCE_FAMILY_REASONS } from "./guidance";
import { guidanceRecords } from "./guidance-records";

describe("the guidance list", () => {
  it("is closed to the four account-owned families", () => {
    expect([...GUIDANCE_FAMILIES].sort()).toEqual([
      "billing",
      "credentials",
      "organization",
      "profile",
    ]);
  });

  it("gives every family one reason an approval cannot supply the authority", () => {
    expect(GUIDANCE_FAMILY_REASONS).toMatchSnapshot();
  });

  it("holds one record per guidance capability, reviewed", () => {
    expect(guidanceRecords()).toMatchSnapshot();
  });

  it("gives every record a route, a labelled button and ordered steps", () => {
    const records = guidanceRecords();

    expect(records.length).toBeGreaterThan(0);

    for (const { name, record } of records) {
      expect(record.route, name).toMatch(/^\//);
      expect(record.action.trim().length, name).toBeGreaterThan(0);
      expect(record.steps.length, name).toBeGreaterThan(0);

      for (const step of record.steps) {
        expect(step.page.trim().length, name).toBeGreaterThan(0);
        expect(step.control.trim().length, name).toBeGreaterThan(0);
        expect(step.outcome.trim().length, name).toBeGreaterThan(0);
      }
    }
  });

  it("answers a record with its family's reason", () => {
    for (const { record } of guidanceRecords()) {
      expect(guidanceReason(record)).toBe(GUIDANCE_FAMILY_REASONS[record.family]);
    }
  });
});
