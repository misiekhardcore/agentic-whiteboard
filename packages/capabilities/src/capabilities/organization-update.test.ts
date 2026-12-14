import type { Actor, MediaStoragePort } from "@v2/contracts";
import { createInMemoryMediaStorage, createInMemoryRoomOwner } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import type { CapabilityContext, MediaRow, MediaRowStore, OrganizationGateway } from "../context";
import { invoke, organizationUpdate } from "../index";
import { unusedBilling, unusedPeople, unusedThreads, unusedWorkspaces } from "../testing";

const person: Actor = { type: "user", userId: "user-1", accountId: "org-1" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "org-1",
  requestedByUserId: "user-1",
};

function gateway(
  role: "owner" | "admin" | "member",
  overrides: Partial<OrganizationGateway> = {},
): OrganizationGateway {
  const base: OrganizationGateway = {
    facts: () => Promise.resolve({ emailVerified: true, ownedOrganizations: 1 }),
    view: () => Promise.resolve(null),
    membership: () =>
      Promise.resolve({
        memberId: "member-1",
        organizationId: "org-1",
        userId: "user-1",
        role,
        personal: false,
      }),
    member: () => Promise.resolve(null),
    create: () => Promise.resolve(),
    invite: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    changeRole: () => Promise.resolve(),
    rename: () => Promise.resolve(),
    setLogo: () => Promise.resolve(),
  };

  return Object.assign(base, overrides);
}

type Images = {
  media: MediaStoragePort;
  mediaRows: MediaRowStore & { all(): MediaRow[] };
};

function images(): Images {
  const rows = new Map<string, MediaRow>();

  return {
    media: createInMemoryMediaStorage(),
    mediaRows: {
      findById: (id) => Promise.resolve(rows.get(id) ?? null),
      insert: (row) => {
        rows.set(row.id, row);
        return Promise.resolve();
      },
      remove: (id) => {
        rows.delete(id);
        return Promise.resolve();
      },
      all: () => [...rows.values()],
    },
  };
}

function context(actor: Actor, organizations: OrganizationGateway): CapabilityContext {
  return {
    actor,
    workspaces: unusedWorkspaces,
    rooms: createInMemoryRoomOwner(),
    organizations,
    billing: unusedBilling,
    threads: unusedThreads,
    people: unusedPeople,
    ...images(),
  };
}

const png = (): ArrayBuffer => new Uint8Array(8).buffer;

describe("organization.update", () => {
  it("lets the owner rename the account", async () => {
    const rename = vi.fn(() => Promise.resolve());

    const result = await invoke(organizationUpdate, context(person, gateway("owner", { rename })), {
      name: "  Orbit Studio  ",
    });

    expect(result).toMatchObject({ ok: true, name: "Orbit Studio" });
    expect(rename).toHaveBeenCalledWith({ organizationId: "org-1", name: "Orbit Studio" });
  });

  it("lets an admin store the account's picture and save its address", async () => {
    const setLogo = vi.fn<
      (input: { organizationId: string; logo: string | null }) => Promise<void>
    >(() => Promise.resolve());
    const stored = images();

    const result = await invoke(
      organizationUpdate,
      { ...context(person, gateway("admin", { setLogo })), ...stored },
      { logo: { contentType: "image/png", bytes: png() } },
    );

    expect(result).toMatchObject({ ok: true });
    expect(setLogo).toHaveBeenCalledTimes(1);
    const input = setLogo.mock.calls[0]?.[0];
    expect(input?.organizationId).toBe("org-1");
    expect(input?.logo).toMatch(/^\/api\/media\/[0-9a-f-]{36}$/);
    expect(stored.mediaRows.all()).toMatchObject([
      { accountId: "org-1", uploadedByUserId: "user-1", contentType: "image/png" },
    ]);
  });

  it("refuses an admin renaming the account and writes nothing", async () => {
    const rename = vi.fn(() => Promise.resolve());

    const result = await invoke(organizationUpdate, context(person, gateway("admin", { rename })), {
      name: "Orbit Studio",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the rename to be refused");
    expect(result.error).toContain("Only the account's owner");
    expect(rename).not.toHaveBeenCalled();
  });

  it("refuses a member changing the name or the picture", async () => {
    const rename = vi.fn(() => Promise.resolve());
    const setLogo = vi.fn(() => Promise.resolve());
    const ctx = context(person, gateway("member", { rename, setLogo }));

    const renamed = await invoke(organizationUpdate, ctx, { name: "Orbit Studio" });
    const pictured = await invoke(organizationUpdate, ctx, {
      logo: { contentType: "image/png", bytes: png() },
    });

    expect(renamed).toMatchObject({ ok: false, code: "forbidden" });
    expect(pictured).toMatchObject({ ok: false, code: "forbidden" });
    expect(rename).not.toHaveBeenCalled();
    expect(setLogo).not.toHaveBeenCalled();
  });

  it("refuses a request to change the account's address", async () => {
    const rename = vi.fn(() => Promise.resolve());

    const result = await invoke(organizationUpdate, context(person, gateway("owner", { rename })), {
      name: "Orbit Studio",
      slug: "orbit",
    });

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the address to be refused");
    expect(result.error).toContain("address");
    expect(rename).not.toHaveBeenCalled();
  });

  it("refuses an empty name", async () => {
    const rename = vi.fn(() => Promise.resolve());

    const result = await invoke(organizationUpdate, context(person, gateway("owner", { rename })), {
      name: "   ",
    });

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
    expect(rename).not.toHaveBeenCalled();
  });

  it("refuses an empty request", async () => {
    const result = await invoke(organizationUpdate, context(person, gateway("owner")), {});

    expect(result).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("answers the agent with the organization answer and writes nothing", async () => {
    const rename = vi.fn(() => Promise.resolve());
    const ctx = context(agent, gateway("owner", { rename }));
    const input = { name: "Orbit Studio" };

    await expect(organizationUpdate.call.authorize(ctx, input)).resolves.toBe(AGENT_CALL);

    const result = await invoke(organizationUpdate, ctx, input);

    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be answered");
    expect(result.error).toBe(AGENT_ANSWERS["organization.update"]);
    expect(rename).not.toHaveBeenCalled();
  });

  it("publishes the change to the account", () => {
    expect(organizationUpdate.changes?.({ name: "Orbit Studio" })).toEqual([
      { key: "organization", scope: "account" },
    ]);
  });
});
