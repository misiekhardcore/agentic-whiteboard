import { describe, expect, it, vi } from "vitest";

import { resolveSessionActor } from "./resolveSessionActor";
import type { IdentityDeps, IdentitySession, StoredMembership } from "./types";

const session: IdentitySession = {
  user: { id: "user-1", name: "Ada", email: "ada@example.com", emailVerified: true },
  session: { activeOrganizationId: "org-1" },
};

const ownership: StoredMembership = {
  memberId: "member-org-1",
  organizationId: "org-1",
  role: "owner",
  organizationName: "Demo organization",
  personal: false,
};
const personal: StoredMembership = {
  memberId: "member-personal-user-1",
  organizationId: "user-1",
  role: "owner",
  organizationName: "Ada",
  personal: true,
};

function deps(overrides: Partial<IdentityDeps> = {}): IdentityDeps {
  return {
    getSession: () => Promise.resolve(session),
    membership: ({ activeOrganizationId }) =>
      Promise.resolve(activeOrganizationId === "org-1" ? ownership : personal),
    ...overrides,
  };
}

describe("resolveSessionActor", () => {
  it("builds the actor and organization from one membership read", async () => {
    const membership = vi.fn(() => Promise.resolve(ownership));

    const resolved = await resolveSessionActor(new Headers(), deps({ membership }));

    expect(resolved).toEqual({
      actor: {
        type: "user",
        userId: "user-1",
        organizationId: "org-1",
        memberId: "member-org-1",
      },
      person: { name: "Ada", email: "ada@example.com", emailVerified: true, image: null },
      organization: { id: "org-1", name: "Demo organization", personal: false },
      role: "owner",
    });
    expect(membership).toHaveBeenCalledTimes(1);
    expect(membership).toHaveBeenCalledWith({
      userId: "user-1",
      activeOrganizationId: "org-1",
    });
  });

  it("answers null without a session", async () => {
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({ getSession: () => Promise.resolve(null) }),
    );

    expect(resolved).toBeNull();
  });

  it("never reads an organization from a request header", async () => {
    const headers = new Headers({
      "x-organization-id": "org-somebody-else",
      "x-user-id": "user-somebody-else",
    });

    const resolved = await resolveSessionActor(headers, deps());

    expect(resolved?.actor).toEqual({
      type: "user",
      userId: "user-1",
      organizationId: "org-1",
      memberId: "member-org-1",
    });
  });

  it("uses the personal organization when the shared membership was lost", async () => {
    const membership = vi.fn(() => Promise.resolve(personal));

    const resolved = await resolveSessionActor(new Headers(), deps({ membership }));

    expect(resolved?.actor).toEqual({
      type: "user",
      userId: "user-1",
      organizationId: "user-1",
      memberId: "member-personal-user-1",
    });
    expect(resolved?.organization).toEqual({ id: "user-1", name: "Ada", personal: true });
    expect(resolved?.role).toBeNull();
    expect(membership.mock.calls).toEqual([[{ userId: "user-1", activeOrganizationId: "org-1" }]]);
  });

  it("resolves an active personal organization", async () => {
    const membership = vi.fn(() => Promise.resolve(personal));
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({
        getSession: () =>
          Promise.resolve({ ...session, session: { activeOrganizationId: "user-1" } }),
        membership,
      }),
    );

    expect(resolved?.actor.organizationId).toBe("user-1");
    expect(resolved?.organization).toEqual({ id: "user-1", name: "Ada", personal: true });
    expect(resolved?.role).toBeNull();
    expect(membership).toHaveBeenCalledTimes(1);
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

    expect(resolved?.actor.organizationId).toBe("user-1");
    expect(membership.mock.calls).toEqual([[{ userId: "user-1", activeOrganizationId: null }]]);
  });

  it("fails loudly when a signed-in person has no live membership", async () => {
    await expect(
      resolveSessionActor(new Headers(), deps({ membership: () => Promise.resolve(null) })),
    ).rejects.toThrow("A signed-in person has no live membership.");
  });

  it("asks the session for the same headers it was given", async () => {
    const headers = new Headers({ cookie: "better-auth.session_token=abc" });
    const getSession = vi.fn(() => Promise.resolve(session));

    await resolveSessionActor(headers, deps({ getSession }));

    expect(getSession).toHaveBeenCalledWith(headers);
  });
});
