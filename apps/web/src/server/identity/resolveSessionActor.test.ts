import { describe, expect, it, vi } from "vitest";

import { resolveSessionActor } from "./resolveSessionActor";
import type { IdentityDeps, IdentityMembership, IdentitySession } from "./types";

const session: IdentitySession = {
  user: { id: "user-1", name: "Ada", email: "ada@example.com", emailVerified: true },
  session: { activeOrganizationId: "org-1" },
};

const ownership: IdentityMembership = {
  memberId: "member-org-1",
  role: "owner",
  organizationName: "Demo account",
  personal: false,
};
const personal: IdentityMembership = {
  memberId: "member-personal-user-1",
  role: "owner",
  organizationName: "Ada",
  personal: true,
};

function deps(overrides: Partial<IdentityDeps> = {}): IdentityDeps {
  return {
    getSession: () => Promise.resolve(session),
    membership: (organizationId) =>
      Promise.resolve(organizationId === "org-1" ? ownership : personal),
    ...overrides,
  };
}

describe("resolveSessionActor", () => {
  it("builds the actor, the account and the membership id from one membership read", async () => {
    const membership = vi.fn(() => Promise.resolve(ownership));

    const resolved = await resolveSessionActor(new Headers(), deps({ membership }));

    expect(resolved).toEqual({
      actor: {
        type: "user",
        userId: "user-1",
        accountId: "org-1",
        memberId: "member-org-1",
      },
      person: { name: "Ada", email: "ada@example.com", emailVerified: true, image: null },
      account: { id: "org-1", organizationId: "org-1", name: "Demo account" },
      role: "owner",
    });
    expect(membership).toHaveBeenCalledTimes(1);
    expect(membership).toHaveBeenCalledWith("org-1", "user-1");
  });

  it("answers null without a session", async () => {
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({ getSession: () => Promise.resolve(null) }),
    );

    expect(resolved).toBeNull();
  });

  it("never reads an account from a request header", async () => {
    const headers = new Headers({
      "x-account-id": "org-somebody-else",
      "x-organization-id": "org-somebody-else",
      "x-user-id": "user-somebody-else",
    });

    const resolved = await resolveSessionActor(headers, deps());

    expect(resolved?.actor).toEqual({
      type: "user",
      userId: "user-1",
      accountId: "org-1",
      memberId: "member-org-1",
    });
  });

  it("treats a session naming a lost membership as the personal account and its membership", async () => {
    const membership = vi.fn((organizationId: string) =>
      Promise.resolve(organizationId === "user-1" ? personal : null),
    );

    const resolved = await resolveSessionActor(new Headers(), deps({ membership }));

    expect(resolved?.actor).toEqual({
      type: "user",
      userId: "user-1",
      accountId: "user-1",
      memberId: "member-personal-user-1",
    });
    expect(resolved?.account).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
    expect(resolved?.role).toBeNull();
    expect(membership.mock.calls).toEqual([
      ["org-1", "user-1"],
      ["user-1", "user-1"],
    ]);
  });

  it("resolves an active personal organization as the personal account and its membership", async () => {
    const membership = vi.fn(() => Promise.resolve(personal));
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({
        getSession: () =>
          Promise.resolve({ ...session, session: { activeOrganizationId: "user-1" } }),
        membership,
      }),
    );

    expect(resolved?.actor).toEqual({
      type: "user",
      userId: "user-1",
      accountId: "user-1",
      memberId: "member-personal-user-1",
    });
    expect(resolved?.account).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
    expect(resolved?.role).toBeNull();
    expect(membership).toHaveBeenCalledTimes(1);
    expect(membership).toHaveBeenCalledWith("user-1", "user-1");
  });

  it("resolves the personal membership when the session names no organization", async () => {
    const membership = vi.fn(() => Promise.resolve(personal));
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({
        getSession: () => Promise.resolve({ ...session, session: { activeOrganizationId: null } }),
        membership,
      }),
    );

    expect(resolved?.actor).toEqual({
      type: "user",
      userId: "user-1",
      accountId: "user-1",
      memberId: "member-personal-user-1",
    });
    expect(membership.mock.calls).toEqual([["user-1", "user-1"]]);
  });

  it("answers null when the person has no live membership for the resolved account", async () => {
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({ membership: () => Promise.resolve(null) }),
    );

    expect(resolved).toBeNull();
  });

  it("asks the session for the same headers it was given", async () => {
    const headers = new Headers({ cookie: "better-auth.session_token=abc" });
    const getSession = vi.fn(() => Promise.resolve(session));

    await resolveSessionActor(headers, deps({ getSession }));

    expect(getSession).toHaveBeenCalledWith(headers);
  });
});
