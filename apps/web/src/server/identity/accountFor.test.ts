import { describe, expect, it } from "vitest";

import { accountFor } from "./accountFor";

const ownership = {
  memberId: "member-org-1",
  role: "owner" as const,
  organizationName: "Demo account",
  personal: false,
};
const personalMembership = {
  memberId: "member-personal-user-1",
  role: "owner" as const,
  organizationName: "Ada",
  personal: true,
};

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
    expect(
      accountFor({
        userId: "user-1",
        personName: "Ada",
        activeOrganizationId: "org-1",
        membership: null,
      }),
    ).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
  });

  it("reads a personal organization as the person's own account", () => {
    expect(
      accountFor({
        userId: "user-1",
        personName: "Ada",
        activeOrganizationId: "user-1",
        membership: personalMembership,
      }),
    ).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
  });
});
