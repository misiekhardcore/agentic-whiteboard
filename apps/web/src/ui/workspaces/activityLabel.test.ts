import { describe, expect, it } from "vitest";

import { activityLabel } from "./activityLabel";

const now = new Date("2026-11-28T12:00:00.000Z");

describe("activityLabel", () => {
  it("names a just-recorded change", () => {
    expect(activityLabel("2026-11-28T11:59:40.000Z", now)).toBe("just now");
  });

  it("counts minutes, hours and days in the singular and plural", () => {
    expect(activityLabel("2026-11-28T11:45:00.000Z", now)).toBe("15 minutes ago");
    expect(activityLabel("2026-11-28T11:00:00.000Z", now)).toBe("1 hour ago");
    expect(activityLabel("2026-11-26T12:00:00.000Z", now)).toBe("2 days ago");
  });

  it("states the date once a week has passed", () => {
    expect(activityLabel("2026-11-01T12:00:00.000Z", now)).toBe("Nov 1, 2026");
  });
});
