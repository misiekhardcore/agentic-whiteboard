import { describe, expect, it } from "vitest";

import { invitationRefusal } from "./invitationRefusal";
import type { InvitationForDecision } from "./types";

const invitation: InvitationForDecision = {
  id: "inv-1",
  email: "invited@example.com",
  role: "admin",
  status: "pending",
  expiresAt: new Date("2026-12-01T00:00:00.000Z"),
  organizationId: "org-1",
};

const now = new Date("2026-11-27T00:00:00.000Z");
const invited = { email: "invited@example.com", emailVerified: true };

describe("invitationRefusal", () => {
  it("accepts the invited address while the invitation is pending", () => {
    expect(invitationRefusal(invitation, invited, now)).toBeNull();
  });

  it("matches the address case-insensitively", () => {
    expect(
      invitationRefusal(invitation, { ...invited, email: "Invited@Example.com" }, now),
    ).toBeNull();
  });

  it("refuses an address that has not been verified", () => {
    // Registering the invited address is not the same as controlling it: without
    // a verified address, the link alone claims the seat.
    expect(invitationRefusal(invitation, { ...invited, emailVerified: false }, now)).toBe(
      "Verify your email address before accepting. The link is in that inbox.",
    );
  });

  it("refuses a person signed in as another address", () => {
    expect(
      invitationRefusal(invitation, { email: "someone@example.com", emailVerified: true }, now),
    ).toContain("invited@example.com");
  });

  it("names the address refusal before the verification refusal", () => {
    expect(
      invitationRefusal(invitation, { email: "someone@example.com", emailVerified: false }, now),
    ).toContain("invited@example.com");
  });

  it("refuses an invitation that has already been accepted", () => {
    expect(invitationRefusal({ ...invitation, status: "accepted" }, invited, now)).toBe(
      "This invitation is no longer pending.",
    );
  });

  it("refuses an expired invitation before it is ever accepted", () => {
    expect(
      invitationRefusal(
        { ...invitation, expiresAt: new Date("2026-11-26T00:00:00.000Z") },
        invited,
        now,
      ),
    ).toBe("This invitation has expired. Ask a team admin to send a new one.");
  });
});
