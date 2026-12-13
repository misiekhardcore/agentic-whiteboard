import { describe, expect, it, vi } from "vitest";

import { resolveSessionActor } from "./resolveSessionActor";
import type { IdentityDeps, IdentitySession } from "./types";

const session: IdentitySession = {
  user: { id: "user-1", name: "Ada", email: "ada@example.com", emailVerified: true },
  session: { activeOrganizationId: "org-1" },
};

const ownership = { role: "owner" as const, organizationName: "Demo account", personal: false };

function deps(overrides: Partial<IdentityDeps> = {}): IdentityDeps {
  return {
    getSession: () => Promise.resolve(session),
    membership: () => Promise.resolve(ownership),
    ...overrides,
  };
}

describe("resolveSessionActor", () => {
  it("builds the actor, the account's name and the person's role from one membership read", async () => {
    const membership = vi.fn(() => Promise.resolve(ownership));

    const resolved = await resolveSessionActor(new Headers(), deps({ membership }));

    expect(resolved).toEqual({
      actor: { type: "user", userId: "user-1", accountId: "org-1" },
      person: { name: "Ada", email: "ada@example.com", emailVerified: true, image: null },
      account: { id: "org-1", organizationId: "org-1", name: "Demo account" },
      role: "owner",
    });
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

    expect(resolved?.actor).toEqual({ type: "user", userId: "user-1", accountId: "org-1" });
  });

  it("treats a session naming a lost membership as the personal account", async () => {
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({ membership: () => Promise.resolve(null) }),
    );

    expect(resolved?.actor).toEqual({ type: "user", userId: "user-1", accountId: "user-1" });
    expect(resolved?.account).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
    expect(resolved?.role).toBeNull();
  });

  it("resolves an active personal organization as the personal account", async () => {
    const resolved = await resolveSessionActor(
      new Headers(),
      deps({
        membership: () =>
          Promise.resolve({ role: "owner", organizationName: "Ada", personal: true }),
      }),
    );

    expect(resolved?.actor).toEqual({ type: "user", userId: "user-1", accountId: "user-1" });
    expect(resolved?.account).toEqual({ id: "user-1", organizationId: null, name: "Ada" });
    expect(resolved?.role).toBeNull();
  });

  it("asks the session for the same headers it was given", async () => {
    const headers = new Headers({ cookie: "better-auth.session_token=abc" });
    const getSession = vi.fn(() => Promise.resolve(session));

    await resolveSessionActor(headers, deps({ getSession }));

    expect(getSession).toHaveBeenCalledWith(headers);
  });
});
