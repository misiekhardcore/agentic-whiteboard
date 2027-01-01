import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const BILLING_PAGE = join(
  import.meta.dirname,
  "../../../app/(app)/dashboard/(settings)/billing/page.tsx",
);

describe("the Billing page's workspace figures", () => {
  it("states the capability's count and limit and never recounts the rows", () => {
    const source = readFileSync(BILLING_PAGE, "utf8");

    expect(source).toContain("view.workspaces");
    expect(source).not.toContain("countActive");
    expect(source).not.toContain("loadWorkspaceIndex");
    expect(source).not.toContain("listWorkspaces");
  });
});
