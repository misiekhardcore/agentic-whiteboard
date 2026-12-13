import type { Actor } from "@v2/contracts";
import { createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { CapabilityContext, OrganizationGateway } from "../context";
import {
  invoke,
  memberChangeRole,
  memberInvite,
  memberRemove,
  organizationCreate,
  organizationRead,
} from "../index";
import { unusedBilling, unusedWorkspaces, unusedThreads } from "../testing";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const person: Actor = { type: "user", userId: "user-1", accountId: "user-1" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "org-1",
  requestedByUserId: "user-1",
};

function gateway(overrides: Partial<OrganizationGateway> = {}): OrganizationGateway {
  const base: OrganizationGateway = {
    facts: () => Promise.resolve({ emailVerified: true, ownedOrganizations: 0 }),
    view: () => Promise.resolve(null),
    membership: () =>
      Promise.resolve({
        memberId: "member-1",
        organizationId: "org-1",
        userId: "user-1",
        role: "owner",
        personal: false,
      }),
    member: () =>
      Promise.resolve({
        memberId: "member-2",
        organizationId: "org-1",
        userId: "user-2",
        role: "member",
        name: "Grace",
        email: "grace@example.com",
      }),
    create: () => Promise.resolve(),
    invite: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    changeRole: () => Promise.resolve(),
    rename: () => Promise.resolve(),
    setLogo: () => Promise.resolve(),
  };

  return Object.assign(base, overrides);
}

function context(actor: Actor, organizations: OrganizationGateway): CapabilityContext {
  return {
    actor,
    workspaces: unusedWorkspaces,
    rooms: createInMemoryRoomOwner(),
    organizations,
    billing: unusedBilling,
    threads: unusedThreads,
  };
}

describe("the account writes declare their dataset", () => {
  it("publishes member changes to the account topic", () => {
    for (const changes of [
      memberInvite.changes?.({ invited: true }),
      memberRemove.changes?.({ removed: true }),
      memberChangeRole.changes?.({ role: "member" }),
    ]) {
      expect(changes).toEqual([{ key: "organization", scope: "account" }]);
    }
  });

  it("publishes a new organization to the person", () => {
    expect(organizationCreate.changes?.({ slug: "a-slug" })).toEqual([
      { key: "organization", scope: "person" },
    ]);
  });
});

describe("organization.create", () => {
  it("creates with a trimmed name and a UUID slug for the signed-in person", async () => {
    const create = vi.fn(() => Promise.resolve());

    const result = await invoke(organizationCreate, context(person, gateway({ create })), {
      name: "  Product design  ",
    });

    if (!result.ok) throw new Error("expected creation to succeed");

    expect(result.slug).toMatch(UUID);
    expect(create).toHaveBeenCalledWith({
      userId: "user-1",
      name: "Product design",
      slug: result.slug,
    });
  });

  it("refuses an unverified address before writing anything", async () => {
    const create = vi.fn(() => Promise.resolve());

    const result = await invoke(
      organizationCreate,
      context(
        person,
        gateway({
          create,
          facts: () => Promise.resolve({ emailVerified: false, ownedOrganizations: 0 }),
        }),
      ),
      { name: "Orbit" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a person who already owns one organization", async () => {
    const create = vi.fn(() => Promise.resolve());

    const result = await invoke(
      organizationCreate,
      context(
        person,
        gateway({
          create,
          facts: () => Promise.resolve({ emailVerified: true, ownedOrganizations: 1 }),
        }),
      ),
      { name: "Second" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses an empty name and writes nothing", async () => {
    const create = vi.fn(() => Promise.resolve());

    const result = await invoke(organizationCreate, context(person, gateway({ create })), {
      name: "   ",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    if (result.ok) throw new Error("expected the call to be refused");
    expect(result.fieldErrors?.name).toBeTypeOf("string");
    expect(create).not.toHaveBeenCalled();
  });

  it("refuses a name longer than sixty characters", async () => {
    const result = await invoke(organizationCreate, context(person, gateway()), {
      name: "a".repeat(61),
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("answers the agent with its answer instead of creating the organization", async () => {
    const result = await invoke(organizationCreate, context(agent, gateway()), { name: "Orbit" });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toContain("I cannot do this for you.");
  });
});

describe("organization.read", () => {
  it("answers the personal account's facts without a membership", async () => {
    const view = {
      account: { id: "user-1", name: "Ada", slug: "user-1", logo: null, personal: true },
      role: null,
      facts: { emailVerified: true, ownedOrganizations: 0 },
      owned: [],
      memberOf: [],
      members: [],
      invitations: [],
    };

    const result = await invoke(
      organizationRead,
      context(person, gateway({ view: () => Promise.resolve(view) })),
      {},
    );

    expect(result).toMatchObject({ ok: true, view });
  });

  function sharedView(role: "owner" | "admin" | "member") {
    return {
      account: { id: "org-1", name: "Demo account", slug: "demo", logo: null, personal: false },
      role,
      facts: { emailVerified: true, ownedOrganizations: 0 },
      owned: [],
      memberOf: [],
      members: [],
      invitations: [],
    };
  }

  it("lets an owner and an admin open a shared account's members section", async () => {
    for (const role of ["owner", "admin"] as const) {
      const view = sharedView(role);
      const result = await invoke(
        organizationRead,
        context(person, gateway({ view: () => Promise.resolve(view) })),
        {},
      );

      expect(result).toMatchObject({ ok: true, view });
    }
  });

  it("refuses a member of a shared account, so the section is policy and not hidden markup", async () => {
    const result = await invoke(
      organizationRead,
      context(person, gateway({ view: () => Promise.resolve(sharedView("member")) })),
      {},
    );

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("member.invite", () => {
  it("lets an owner invite an admin", async () => {
    const invite = vi.fn(() => Promise.resolve());

    const result = await invoke(memberInvite, context(person, gateway({ invite })), {
      email: "Grace@Example.com",
      role: "admin",
    });

    expect(result).toEqual({ ok: true, invited: true });
    expect(invite).toHaveBeenCalledWith({
      organizationId: "org-1",
      email: "grace@example.com",
      role: "admin",
    });
  });

  it("refuses a member, and the write does not run", async () => {
    const invite = vi.fn(() => Promise.resolve());

    const result = await invoke(
      memberInvite,
      context(
        person,
        gateway({
          invite,
          membership: () =>
            Promise.resolve({
              memberId: "member-1",
              organizationId: "org-1",
              userId: "user-1",
              role: "member",
              personal: false,
            }),
        }),
      ),
      { email: "grace@example.com", role: "member" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(invite).not.toHaveBeenCalled();
  });

  it("refuses an admin inviting another owner", async () => {
    const invite = vi.fn(() => Promise.resolve());

    const result = await invoke(
      memberInvite,
      context(
        person,
        gateway({
          invite,
          membership: () =>
            Promise.resolve({
              memberId: "member-1",
              organizationId: "org-1",
              userId: "user-1",
              role: "admin",
              personal: false,
            }),
        }),
      ),
      { email: "grace@example.com", role: "owner" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(invite).not.toHaveBeenCalled();
  });

  it("refuses an invalid address", async () => {
    const result = await invoke(memberInvite, context(person, gateway()), {
      email: "not-an-address",
      role: "member",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });
});

describe("member.remove", () => {
  function resourceContext(
    role: "owner" | "admin" | "member",
    targetRole: "owner" | "admin" | "member",
  ) {
    return context(
      person,
      gateway({
        membership: () =>
          Promise.resolve({
            memberId: "member-1",
            organizationId: "org-1",
            userId: "user-1",
            role,
            personal: false,
          }),
        member: () =>
          Promise.resolve({
            memberId: "member-2",
            organizationId: "org-1",
            userId: "user-2",
            role: targetRole,
            name: "Grace",
            email: "grace@example.com",
          }),
      }),
    );
  }

  it("lets an owner remove a member", async () => {
    const remove = vi.fn(() => Promise.resolve());
    const ctx = resourceContext("owner", "member");
    ctx.organizations.remove = remove;

    const result = await invoke(memberRemove, ctx, { memberId: "member-2" });

    expect(result).toEqual({ ok: true, removed: true });
    expect(remove).toHaveBeenCalledWith({ organizationId: "org-1", memberId: "member-2" });
  });

  it("refuses an admin removing the owner", async () => {
    const remove = vi.fn(() => Promise.resolve());
    const ctx = resourceContext("admin", "owner");
    ctx.organizations.remove = remove;

    const result = await invoke(memberRemove, ctx, { memberId: "member-2" });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(remove).not.toHaveBeenCalled();
  });

  it("refuses a member removing anyone", async () => {
    const result = await invoke(memberRemove, resourceContext("member", "member"), {
      memberId: "member-2",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("does not find a member of another organization", async () => {
    const result = await invoke(
      memberRemove,
      context(person, gateway({ member: () => Promise.resolve(null) })),
      { memberId: "member-other" },
    );

    expect(result).toMatchObject({ ok: false, code: "not-found" });
  });
});

describe("member.changeRole", () => {
  function contextFor(
    role: "owner" | "admin" | "member",
    targetRole: "owner" | "admin" | "member",
  ) {
    return context(
      person,
      gateway({
        membership: () =>
          Promise.resolve({
            memberId: "member-1",
            organizationId: "org-1",
            userId: "user-1",
            role,
            personal: false,
          }),
        member: () =>
          Promise.resolve({
            memberId: "member-2",
            organizationId: "org-1",
            userId: "user-2",
            role: targetRole,
            name: "Grace",
            email: "grace@example.com",
          }),
      }),
    );
  }

  it("lets an owner make a member an admin", async () => {
    const changeRole = vi.fn(() => Promise.resolve());
    const ctx = contextFor("owner", "member");
    ctx.organizations.changeRole = changeRole;

    const result = await invoke(memberChangeRole, ctx, { memberId: "member-2", role: "admin" });

    expect(result).toEqual({ ok: true, role: "admin" });
    expect(changeRole).toHaveBeenCalledWith({
      organizationId: "org-1",
      memberId: "member-2",
      role: "admin",
    });
  });

  it("refuses an admin granting the owner role", async () => {
    const result = await invoke(memberChangeRole, contextFor("admin", "member"), {
      memberId: "member-2",
      role: "owner",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });

  it("refuses changing your own role", async () => {
    const ctx = context(
      person,
      gateway({
        membership: () =>
          Promise.resolve({
            memberId: "member-1",
            organizationId: "org-1",
            userId: "user-1",
            role: "owner",
            personal: false,
          }),
        member: () =>
          Promise.resolve({
            memberId: "member-1",
            organizationId: "org-1",
            userId: "user-1",
            role: "owner",
            name: "Ada",
            email: "ada@example.com",
          }),
      }),
    );

    const result = await invoke(memberChangeRole, ctx, { memberId: "member-1", role: "admin" });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("a personal account", () => {
  const personalMembership = {
    memberId: "member-personal",
    organizationId: "user-1",
    userId: "user-1",
    role: "owner" as const,
    personal: true,
  };

  it("refuses an invitation into its one-person organization", async () => {
    const invite = vi.fn(() => Promise.resolve());

    const result = await invoke(
      memberInvite,
      context(person, gateway({ membership: () => Promise.resolve(personalMembership), invite })),
      { email: "grace@example.com", role: "member" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the invitation to be refused");
    expect(result.error).toContain("Create an organization");
    expect(invite).not.toHaveBeenCalled();
  });

  it("refuses to remove someone from it", async () => {
    const remove = vi.fn(() => Promise.resolve());

    const result = await invoke(
      memberRemove,
      context(
        person,
        gateway({
          membership: () => Promise.resolve(personalMembership),
          member: () =>
            Promise.resolve({
              memberId: "member-personal",
              organizationId: "user-1",
              userId: "user-1",
              role: "owner",
              name: "Ada",
              email: "ada@example.com",
            }),
          remove,
        }),
      ),
      { memberId: "member-personal" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(remove).not.toHaveBeenCalled();
  });

  it("refuses to change a role in it", async () => {
    const changeRole = vi.fn(() => Promise.resolve());

    const result = await invoke(
      memberChangeRole,
      context(
        person,
        gateway({
          membership: () => Promise.resolve(personalMembership),
          member: () =>
            Promise.resolve({
              memberId: "member-personal",
              organizationId: "user-1",
              userId: "user-1",
              role: "owner",
              name: "Ada",
              email: "ada@example.com",
            }),
          changeRole,
        }),
      ),
      { memberId: "member-personal", role: "member" },
    );

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    expect(changeRole).not.toHaveBeenCalled();
  });
});
