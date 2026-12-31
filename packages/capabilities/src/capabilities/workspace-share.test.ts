import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { absentPorts } from "../absent-ports";
import { AGENT_ANSWERS, AGENT_CALL } from "../agent-answer";
import { isPreparedCall } from "../authorize";
import type { BillingContext, BillingGateway, BillingRecords } from "../billing/types";
import type {
  CapabilityContext,
  WorkspaceRecord,
  WorkspaceShareLinkRecord,
  WorkspaceShareReader,
} from "../context";
import { invoke } from "../invoke";

import { workspaceShareCreate } from "./workspace-share-create";
import { workspaceShareRevoke } from "./workspace-share-revoke";

const person: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-1",
};
const outsider: Actor = {
  memberId: "member-2",
  type: "user",
  userId: "user-2",
  organizationId: "org-2",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-1",
  userId: "user-1",
};

const workspace: WorkspaceRecord = {
  id: "ws-1",
  name: "Launch plan",
  organizationId: "org-1",
  docRoomId: "doc-1",
  archived: false,
  permission: "edit",
};

const inDays = (days: number): string =>
  new Date(Date.now() + days * 24 * 60 * 60 * 1_000).toISOString();

const billingContext: BillingContext = {
  organization: { id: "org-1", name: "Ada", personal: true },
  owner: { ownerType: "person", ownerId: "org-1" },
  role: null,
  activeMembers: 1,
  memberId: "member-1",
};

function recordsFor(planId: "free" | "pro" | "team" | "enterprise"): BillingRecords {
  return {
    entitlement: { planId, seats: 1, periodStart: inDays(-10), periodEnd: inDays(20) },
    credits: { used: 0, reserved: 0 },
    subscription: null,
    paymentFailure: null,
    invoices: [],
  };
}

function billingFor(records: BillingRecords): BillingGateway {
  return {
    context: () => Promise.resolve(billingContext),
    records: () => Promise.resolve(records),
    checkout: () => Promise.reject(new Error("billing_checkout was not expected")),
    portal: () => Promise.reject(new Error("billing_portal was not expected")),
    reserveCredits: () => Promise.reject(new Error("run_reserve was not expected")),
    settleRun: () => Promise.reject(new Error("run_settle was not expected")),
  };
}

function sharesOf(existing: WorkspaceShareLinkRecord | null = null): WorkspaceShareReader & {
  created: Parameters<WorkspaceShareReader["create"]>[0][];
  revoked: string[];
} {
  let link = existing;
  const created: Parameters<WorkspaceShareReader["create"]>[0][] = [];
  const revoked: string[] = [];

  return {
    created,
    revoked,
    find: () => Promise.resolve(link),
    create: (input) => {
      created.push(input);
      link = {
        workspaceId: input.workspaceId,
        token: input.token,
        createdByUserId: input.createdByUserId,
        createdBy: "Ada",
        createdAt: "2026-12-30T10:00:00.000Z",
      };
      return Promise.resolve(link);
    },
    revoke: (workspaceId) => {
      revoked.push(workspaceId);
      const had = link !== null;
      link = null;
      return Promise.resolve(had);
    },
    resolve: () => Promise.resolve(null),
  };
}

function context(
  options: {
    actor?: Actor;
    workspace?: WorkspaceRecord | null;
    records?: BillingRecords;
    shares?: WorkspaceShareReader;
  } = {},
): CapabilityContext {
  const record = options.workspace === undefined ? workspace : options.workspace;

  return {
    actor: options.actor ?? person,
    workspaces: {
      ...absentPorts.workspaces,
      findById: (id) => Promise.resolve(record !== null && record.id === id ? record : null),
    },
    billing: billingFor(options.records ?? recordsFor("pro")),
    shares: options.shares ?? sharesOf(),
  };
}

describe("workspace_share_create", () => {
  it("mints one opaque link for an editor on a paid plan", async () => {
    const shares = sharesOf();

    const result = await invoke(workspaceShareCreate, context({ shares }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true, workspaceId: "ws-1" });
    if (!result.ok) throw new Error("expected the link to be created");
    expect(result.link.token.length).toBeGreaterThan(20);
    expect(result.link.token).not.toContain("ws-1");
    expect(result.link).toMatchObject({
      createdAt: "2026-12-30T10:00:00.000Z",
      createdBy: "Ada",
    });
    expect(shares.created).toEqual([
      {
        workspaceId: "ws-1",
        token: result.link.token,
        createdByUserId: "user-1",
      },
    ]);
  });

  it("refuses Free with the plan name and the upgrade route", async () => {
    const shares = sharesOf();

    const result = await invoke(
      workspaceShareCreate,
      context({ shares, records: recordsFor("free") }),
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "limit-reached" });
    if (result.ok) throw new Error("expected the create to be refused");
    expect(result.error).toContain("Free");
    expect(result.error).toContain("Pro");
    expect(result.error).toContain("/dashboard/billing");
    expect(shares.created).toEqual([]);
  });

  it.each(["pro", "team", "enterprise"] as const)("mints on the %s plan", async (planId) => {
    const result = await invoke(workspaceShareCreate, context({ records: recordsFor(planId) }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true });
  });

  it("keeps one active link per workspace", async () => {
    const existing: WorkspaceShareLinkRecord = {
      workspaceId: "ws-1",
      token: "existing-token",
      createdByUserId: "user-1",
      createdBy: "Ada",
      createdAt: "2026-12-30T09:00:00.000Z",
    };
    const shares = sharesOf(existing);

    const result = await invoke(workspaceShareCreate, context({ shares }), {
      workspaceId: "ws-1",
    });

    expect(result).toMatchObject({ ok: true, link: { token: "existing-token" } });
    expect(shares.created).toEqual([]);
  });

  it("refuses an archived workspace as read-only", async () => {
    const shares = sharesOf();

    const result = await invoke(
      workspaceShareCreate,
      context({ shares, workspace: { ...workspace, archived: true } }),
      { workspaceId: "ws-1" },
    );

    expect(result).toMatchObject({ ok: false, code: "read-only" });
    expect(shares.created).toEqual([]);
  });

  it("refuses a non-member and a view-level actor as not-found", async () => {
    expect(
      await invoke(workspaceShareCreate, context({ actor: outsider }), { workspaceId: "ws-1" }),
    ).toMatchObject({ ok: false, code: "not-found" });
    expect(
      await invoke(
        workspaceShareCreate,
        context({ workspace: { ...workspace, permission: "view" } }),
        { workspaceId: "ws-1" },
      ),
    ).toMatchObject({ ok: false, code: "not-found" });
  });

  it("answers the agent with AGENT_ANSWERS and mints nothing", async () => {
    const shares = sharesOf();
    const capabilityContext = context({ actor: agent, shares });

    const authorization = await workspaceShareCreate.call.authorize(capabilityContext, {
      workspaceId: "ws-1",
    });
    expect(isPreparedCall(authorization) && authorization.row).toBe(AGENT_CALL);

    const result = await invoke(workspaceShareCreate, capabilityContext, { workspaceId: "ws-1" });
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be refused");
    expect(result.error).toBe(AGENT_ANSWERS.workspace_share_create);
    expect(result.error).toContain("Share");
    expect(result.error).toContain("/workspaces");
    expect(shares.created).toEqual([]);
  });
});

describe("workspace_share_revoke", () => {
  it("revokes on any plan, including after a downgrade to Free", async () => {
    const shares = sharesOf({
      workspaceId: "ws-1",
      token: "existing-token",
      createdByUserId: "user-1",
      createdBy: "Ada",
      createdAt: "2026-12-30T09:00:00.000Z",
    });

    const result = await invoke(
      workspaceShareRevoke,
      context({ shares, records: recordsFor("free") }),
      { workspaceId: "ws-1" },
    );

    expect(result).toEqual({ ok: true, workspaceId: "ws-1", revoked: true });
    expect(shares.revoked).toEqual(["ws-1"]);
  });

  it("refuses a non-member as not-found", async () => {
    const shares = sharesOf();

    expect(
      await invoke(workspaceShareRevoke, context({ actor: outsider, shares }), {
        workspaceId: "ws-1",
      }),
    ).toMatchObject({ ok: false, code: "not-found" });
    expect(shares.revoked).toEqual([]);
  });

  it("answers the agent with AGENT_ANSWERS and revokes nothing", async () => {
    const shares = sharesOf({
      workspaceId: "ws-1",
      token: "existing-token",
      createdByUserId: "user-1",
      createdBy: "Ada",
      createdAt: "2026-12-30T09:00:00.000Z",
    });
    const capabilityContext = context({ actor: agent, shares });

    const authorization = await workspaceShareRevoke.call.authorize(capabilityContext, {
      workspaceId: "ws-1",
    });
    expect(isPreparedCall(authorization) && authorization.row).toBe(AGENT_CALL);

    const result = await invoke(workspaceShareRevoke, capabilityContext, { workspaceId: "ws-1" });
    expect(result).toMatchObject({ ok: false, code: "forbidden" });
    if (result.ok) throw new Error("expected the agent to be refused");
    expect(result.error).toBe(AGENT_ANSWERS.workspace_share_revoke);
    expect(result.error).toContain("Revoke");
    expect(result.error).toContain("/workspaces");
    expect(shares.revoked).toEqual([]);
  });
});
