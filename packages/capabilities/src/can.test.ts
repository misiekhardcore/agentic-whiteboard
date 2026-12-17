import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { can } from "./can";
import type { WorkspaceAction } from "./can";

const person = (organizationId: string, memberId = `member-${organizationId}`): Actor => ({
  type: "user",
  userId: "user-1",
  organizationId,
  memberId,
});

const agent = (organizationId: string, memberId = `member-${organizationId}`): Actor => ({
  type: "agent",
  runId: "run-1",
  organizationId,
  requestedByUserId: "user-1",
  memberId,
});

const matrix: {
  name: string;
  actor: Actor;
  action: WorkspaceAction;
  organizationId: string;
  archived: boolean;
  allowed: boolean;
}[] = [
  {
    name: "a person reads a workspace in their organization",
    actor: person("org-1"),
    action: "workspace.read",
    organizationId: "org-1",
    archived: false,
    allowed: true,
  },
  {
    name: "a person cannot read another organization's workspace",
    actor: person("org-2"),
    action: "workspace.read",
    organizationId: "org-1",
    archived: false,
    allowed: false,
  },
  {
    name: "an agent reads on behalf of a person in the organization",
    actor: agent("org-1"),
    action: "workspace.read",
    organizationId: "org-1",
    archived: false,
    allowed: true,
  },
  {
    name: "an agent cannot read another organization's workspace",
    actor: agent("org-2"),
    action: "workspace.read",
    organizationId: "org-1",
    archived: false,
    allowed: false,
  },
  {
    name: "an archived workspace stays readable",
    actor: person("org-1"),
    action: "workspace.read",
    organizationId: "org-1",
    archived: true,
    allowed: true,
  },
  {
    name: "a person writes a workspace in their organization",
    actor: person("org-1"),
    action: "workspace.write",
    organizationId: "org-1",
    archived: false,
    allowed: true,
  },
  {
    name: "a person cannot write another organization's workspace",
    actor: person("org-2"),
    action: "workspace.write",
    organizationId: "org-1",
    archived: false,
    allowed: false,
  },
  {
    name: "an agent writes in the organization it acts for",
    actor: agent("org-1"),
    action: "workspace.write",
    organizationId: "org-1",
    archived: false,
    allowed: true,
  },
  {
    name: "an agent cannot write another organization's workspace",
    actor: agent("org-2"),
    action: "workspace.write",
    organizationId: "org-1",
    archived: false,
    allowed: false,
  },
  {
    name: "the lifecycle, not can(), makes an archived write read-only",
    actor: person("org-1"),
    action: "workspace.write",
    organizationId: "org-1",
    archived: true,
    allowed: true,
  },
];

describe("can", () => {
  it.each(matrix)("$name", ({ actor, action, organizationId, archived, allowed }) => {
    expect(can(actor, action, { organizationId, archived })).toBe(allowed);
  });
});

describe("can: thread ownership", () => {
  const thread = { memberId: "member-org-1" };

  it("lets a person read and write the thread their membership owns", () => {
    expect(can(person("org-1"), "thread.read", thread)).toBe(true);
    expect(can(person("org-1"), "thread.write", thread)).toBe(true);
  });

  it("refuses another membership in the same organization", () => {
    expect(can(person("org-1", "member-org-2"), "thread.read", thread)).toBe(false);
    expect(can(person("org-1", "member-org-2"), "thread.write", thread)).toBe(false);
  });

  it("lets an agent write the requester's thread and never read it", () => {
    expect(can(agent("org-1"), "thread.write", thread)).toBe(true);
    expect(can(agent("org-1"), "thread.read", thread)).toBe(false);
  });

  it("refuses an agent whose membership is not the thread's owner", () => {
    expect(can(agent("org-1", "member-org-2"), "thread.write", thread)).toBe(false);
  });
});

describe("can: media", () => {
  const picture = { organizationId: "org-1", uploadedByUserId: "user-1" };

  it("lets an actor in the organization read the picture", () => {
    expect(can(person("org-1"), "media.read", picture)).toBe(true);
    expect(can(agent("org-1"), "media.read", picture)).toBe(true);
  });

  it("lets the uploader read their own picture in every organization", () => {
    expect(can(person("user-1"), "media.read", picture)).toBe(true);
    expect(can(person("org-2"), "media.read", picture)).toBe(true);
  });

  it("keeps another person outside the organization away", () => {
    const outsider = {
      type: "user" as const,
      userId: "user-2",
      organizationId: "user-2",
      memberId: "member-user-2",
    };

    expect(can(outsider, "media.read", picture)).toBe(false);
    expect(can(agent("org-2"), "media.read", { ...picture, uploadedByUserId: "user-2" })).toBe(
      false,
    );
  });
});

describe("can: organization management", () => {
  const owner = person("org-1");
  const admin = person("org-1");
  const memberRole = { organizationId: "org-1", role: "member" as const };

  it("lets owners and admins invite, but not members", () => {
    expect(can(owner, "member.invite", { ...memberRole, role: "owner" })).toBe(true);
    expect(can(admin, "member.invite", { ...memberRole, role: "admin" })).toBe(true);
    expect(can(admin, "member.invite", memberRole)).toBe(false);
  });

  it("only lets an owner grant the owner role", () => {
    expect(
      can(admin, "member.invite", { ...memberRole, role: "admin", assignedRole: "owner" }),
    ).toBe(false);
    expect(
      can(owner, "member.invite", { ...memberRole, role: "owner", assignedRole: "owner" }),
    ).toBe(true);
  });

  it("refuses removing or re-roling yourself", () => {
    const self = { ...memberRole, role: "owner" as const, targetUserId: "user-1" };
    expect(can(person("org-1"), "member.remove", { ...self, targetRole: "owner" })).toBe(false);
    expect(
      can(person("org-1"), "member.changeRole", {
        ...self,
        targetRole: "owner",
        assignedRole: "admin",
      }),
    ).toBe(false);
  });

  it("refuses an admin removing an owner", () => {
    expect(
      can(admin, "member.remove", {
        ...memberRole,
        role: "admin",
        targetUserId: "user-2",
        targetRole: "owner",
      }),
    ).toBe(false);
  });

  it("reserves renaming the organization to its owner", () => {
    expect(can(owner, "organization.rename", { ...memberRole, role: "owner" })).toBe(true);
    expect(can(admin, "organization.rename", memberRole)).toBe(false);
  });

  it("lets only owners and admins open the members section", () => {
    expect(can(owner, "member.read", { ...memberRole, role: "owner" })).toBe(true);
    expect(can(admin, "member.read", { ...memberRole, role: "admin" })).toBe(true);
    expect(can(admin, "member.read", memberRole)).toBe(false);
    expect(can(agent("org-1"), "member.read", { ...memberRole, role: "owner" })).toBe(false);
  });

  it("gives the agent no organization-management power", () => {
    expect(can(agent("org-1"), "member.invite", { ...memberRole, role: "owner" })).toBe(false);
    expect(
      can(agent("org-1"), "member.remove", {
        ...memberRole,
        role: "owner",
        targetUserId: "user-2",
        targetRole: "member",
      }),
    ).toBe(false);
    expect(can(agent("org-1"), "organization.rename", { ...memberRole, role: "owner" })).toBe(
      false,
    );
  });

  it("lets only owners and admins read or write the model settings", () => {
    for (const action of [
      "organization.modelConfig.read",
      "organization.modelConfig.write",
    ] as const) {
      expect(can(owner, action, { ...memberRole, role: "owner" })).toBe(true);
      expect(can(admin, action, { ...memberRole, role: "admin" })).toBe(true);
      expect(can(person("org-1"), action, memberRole)).toBe(false);
      expect(can(agent("org-1"), action, { ...memberRole, role: "owner" })).toBe(false);
    }
  });
});
