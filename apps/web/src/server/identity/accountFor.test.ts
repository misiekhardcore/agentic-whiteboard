import { describe, expect, it } from "vitest";

import { accountFor } from "./accountFor";

const ownership = { role: "owner" as const, organizationName: "Demo account" };

describe("accountFor", () => {
  it("uses the organization the session names when the person is a member", () => {
    expect(
      accountFor({
        userId: "user-1",
        personName: "Ada",
        activeOrganizationId: "org-1",
        membership: ownership,
      }),
    ).toEqual({ id: "org-1", organizationId: "org-1", name: "Demo account" });
  });

  it("uses the person's own account when the session names no organization", () => {
    expect(
      accountFor({
        userId: "user-1",
        personName: "Ada",
        activeOrganizationId: null,
        membership: null,
      }),
    ).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
  });

  it("falls back to the personal account when the membership is gone", () => {
    // A removed member keeps a cookie naming the organization. The account is
    // the person's own rather than the organization they no longer belong to.
    expect(
      accountFor({
        userId: "user-1",
        personName: "Ada",
        activeOrganizationId: "org-1",
        membership: null,
      }),
    ).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
  });
});
