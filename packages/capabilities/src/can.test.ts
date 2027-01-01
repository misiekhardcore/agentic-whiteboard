import type { Actor } from "@v2/contracts";
import { describe, expect, it } from "vitest";

import { can } from "./can";
import type { SharePrincipal, WorkspaceAction } from "./can";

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
  userId: "user-1",
  memberId,
});

const matrix: {
  name: string;
  actor: Actor;
  action: WorkspaceAction;
  organizationId: string;
  archived: boolean;
  permission: "view" | "share" | "edit";
  allowed: boolean;
}[] = [
  {
    name: "a person reads a workspace in their organization",
    actor: person("org-1"),
    action: "workspace_read",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: true,
  },
  {
    name: "a person cannot read another organization's workspace",
    actor: person("org-2"),
    action: "workspace_read",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: false,
  },
  {
    name: "an agent reads on behalf of a person in the organization",
    actor: agent("org-1"),
    action: "workspace_read",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: true,
  },
  {
    name: "an agent cannot read another organization's workspace",
    actor: agent("org-2"),
    action: "workspace_read",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: false,
  },
  {
    name: "an archived workspace stays readable",
    actor: person("org-1"),
    action: "workspace_read",
    organizationId: "org-1",
    archived: true,
    permission: "edit",
    allowed: true,
  },
  {
    name: "a person writes a workspace in their organization",
    actor: person("org-1"),
    action: "workspace_write",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: true,
  },
  {
    name: "a person cannot write another organization's workspace",
    actor: person("org-2"),
    action: "workspace_write",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: false,
  },
  {
    name: "an agent writes in the organization it acts for",
    actor: agent("org-1"),
    action: "workspace_write",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: true,
  },
  {
    name: "an agent cannot write another organization's workspace",
    actor: agent("org-2"),
    action: "workspace_write",
    organizationId: "org-1",
    archived: false,
    permission: "edit",
    allowed: false,
  },
  {
    name: "the lifecycle, not can(), makes an archived write read-only",
    actor: person("org-1"),
    action: "workspace_write",
    organizationId: "org-1",
    archived: true,
    permission: "edit",
    allowed: true,
  },
];

describe("can", () => {
  it.each(matrix)("$name", ({ actor, action, organizationId, archived, permission, allowed }) => {
    expect(can(actor, action, { organizationId, archived, permission })).toBe(allowed);
  });
});

describe("can: workspace permission levels", () => {
  const workspace = { organizationId: "org-1", archived: false, permission: "edit" as const };

  it("lets an editor share the workspace", () => {
    expect(can(person("org-1"), "workspace_share", workspace)).toBe(true);
    expect(can(agent("org-1"), "workspace_share", workspace)).toBe(true);
  });

  it("refuses a view-level actor the share and write actions", () => {
    const viewed = { ...workspace, permission: "view" as const };

    expect(can(person("org-1"), "workspace_read", viewed)).toBe(true);
    expect(can(person("org-1"), "workspace_share", viewed)).toBe(false);
    expect(can(person("org-1"), "workspace_write", viewed)).toBe(false);
  });

  it("lets a share-level actor share and read but not write", () => {
    const shared = { ...workspace, permission: "share" as const };

    expect(can(person("org-1"), "workspace_read", shared)).toBe(true);
    expect(can(person("org-1"), "workspace_share", shared)).toBe(true);
    expect(can(person("org-1"), "workspace_write", shared)).toBe(false);
  });

  it("refuses a non-member every workspace action", () => {
    expect(can(person("org-2"), "workspace_share", workspace)).toBe(false);
    expect(can(person("org-2"), "workspace_read", workspace)).toBe(false);
    expect(can(person("org-2"), "workspace_write", workspace)).toBe(false);
  });

  it("keeps the edit permission of an archived workspace", () => {
    expect(can(person("org-1"), "workspace_write", { ...workspace, archived: true })).toBe(true);
  });
});

describe("can: content scopes", () => {
  const workspace = { organizationId: "org-1", archived: false, permission: "edit" as const };

  it("lets an editor read and write the document and canvas", () => {
    for (const action of ["doc_read", "doc_write", "canvas_read", "canvas_write"] as const) {
      expect(can(person("org-1"), action, workspace)).toBe(true);
      expect(can(agent("org-1"), action, workspace)).toBe(true);
    }
  });

  it("refuses a view-level actor writes on both surfaces", () => {
    const viewed = { ...workspace, permission: "view" as const };

    expect(can(person("org-1"), "doc_read", viewed)).toBe(true);
    expect(can(person("org-1"), "canvas_read", viewed)).toBe(true);
    expect(can(person("org-1"), "doc_write", viewed)).toBe(false);
    expect(can(person("org-1"), "canvas_write", viewed)).toBe(false);
  });

  it("refuses every content action outside the organization", () => {
    for (const action of ["doc_read", "doc_write", "canvas_read", "canvas_write"] as const) {
      expect(can(person("org-2"), action, workspace)).toBe(false);
    }
  });
});

describe("can: share link principal", () => {
  const share = (organizationId: string): SharePrincipal => ({ type: "share", organizationId });
  const viewed = { organizationId: "org-1", archived: false, permission: "view" as const };

  it("lets a share link read the workspace, document and canvas", () => {
    for (const action of ["workspace_read", "doc_read", "canvas_read"] as const) {
      expect(can(share("org-1"), action, viewed)).toBe(true);
    }
  });

  it("refuses every share and write action", () => {
    for (const action of [
      "workspace_share",
      "workspace_write",
      "doc_write",
      "canvas_write",
    ] as const) {
      expect(can(share("org-1"), action, viewed)).toBe(false);
    }
  });

  it("keeps a share link read-only even when the resource carries edit", () => {
    const editable = { ...viewed, permission: "edit" as const };

    expect(can(share("org-1"), "doc_read", editable)).toBe(true);
    expect(can(share("org-1"), "doc_write", editable)).toBe(false);
  });

  it("refuses a share link from another organization", () => {
    expect(can(share("org-2"), "doc_read", viewed)).toBe(false);
  });
});

describe("can: thread ownership", () => {
  const thread = { memberId: "member-org-1" };

  it("lets a person read and write the thread their membership owns", () => {
    expect(can(person("org-1"), "thread_read", thread)).toBe(true);
    expect(can(person("org-1"), "thread_write", thread)).toBe(true);
  });

  it("refuses another membership in the same organization", () => {
    expect(can(person("org-1", "member-org-2"), "thread_read", thread)).toBe(false);
    expect(can(person("org-1", "member-org-2"), "thread_write", thread)).toBe(false);
  });

  it("lets an agent write the requester's thread and never read it", () => {
    expect(can(agent("org-1"), "thread_write", thread)).toBe(true);
    expect(can(agent("org-1"), "thread_read", thread)).toBe(false);
  });

  it("refuses an agent whose membership is not the thread's owner", () => {
    expect(can(agent("org-1", "member-org-2"), "thread_write", thread)).toBe(false);
  });
});

describe("can: media", () => {
  const picture = { organizationId: "org-1", uploadedByUserId: "user-1" };

  it("lets an actor in the organization read the picture", () => {
    expect(can(person("org-1"), "media_read", picture)).toBe(true);
    expect(can(agent("org-1"), "media_read", picture)).toBe(true);
  });

  it("lets the uploader read their own picture in every organization", () => {
    expect(can(person("user-1"), "media_read", picture)).toBe(true);
    expect(can(person("org-2"), "media_read", picture)).toBe(true);
  });

  it("keeps another person outside the organization away", () => {
    const outsider = {
      type: "user" as const,
      userId: "user-2",
      organizationId: "user-2",
      memberId: "member-user-2",
    };

    expect(can(outsider, "media_read", picture)).toBe(false);
    expect(can(agent("org-2"), "media_read", { ...picture, uploadedByUserId: "user-2" })).toBe(
      false,
    );
  });
});

describe("can: organization management", () => {
  const owner = person("org-1");
  const admin = person("org-1");
  const memberRole = { organizationId: "org-1", role: "member" as const };

  it("lets owners and admins invite, but not members", () => {
    expect(can(owner, "member_invite", { ...memberRole, role: "owner" })).toBe(true);
    expect(can(admin, "member_invite", { ...memberRole, role: "admin" })).toBe(true);
    expect(can(admin, "member_invite", memberRole)).toBe(false);
  });

  it("only lets an owner grant the owner role", () => {
    expect(
      can(admin, "member_invite", { ...memberRole, role: "admin", assignedRole: "owner" }),
    ).toBe(false);
    expect(
      can(owner, "member_invite", { ...memberRole, role: "owner", assignedRole: "owner" }),
    ).toBe(true);
  });

  it("refuses removing or re-roling yourself", () => {
    const self = { ...memberRole, role: "owner" as const, targetUserId: "user-1" };
    expect(can(person("org-1"), "member_remove", { ...self, targetRole: "owner" })).toBe(false);
    expect(
      can(person("org-1"), "member_changeRole", {
        ...self,
        targetRole: "owner",
        assignedRole: "admin",
      }),
    ).toBe(false);
  });

  it("refuses an admin removing an owner", () => {
    expect(
      can(admin, "member_remove", {
        ...memberRole,
        role: "admin",
        targetUserId: "user-2",
        targetRole: "owner",
      }),
    ).toBe(false);
  });

  it("reserves renaming the organization to its owner", () => {
    expect(can(owner, "organization_rename", { ...memberRole, role: "owner" })).toBe(true);
    expect(can(admin, "organization_rename", memberRole)).toBe(false);
  });

  it("lets only owners and admins open the members section", () => {
    expect(can(owner, "member_read", { ...memberRole, role: "owner" })).toBe(true);
    expect(can(admin, "member_read", { ...memberRole, role: "admin" })).toBe(true);
    expect(can(admin, "member_read", memberRole)).toBe(false);
    expect(can(agent("org-1"), "member_read", { ...memberRole, role: "owner" })).toBe(false);
  });

  it("gives the agent no organization-management power", () => {
    expect(can(agent("org-1"), "member_invite", { ...memberRole, role: "owner" })).toBe(false);
    expect(
      can(agent("org-1"), "member_remove", {
        ...memberRole,
        role: "owner",
        targetUserId: "user-2",
        targetRole: "member",
      }),
    ).toBe(false);
    expect(can(agent("org-1"), "organization_rename", { ...memberRole, role: "owner" })).toBe(
      false,
    );
  });

  it("lets only owners and admins read or write the secrets", () => {
    for (const action of ["organization_secret_read", "organization_secret_write"] as const) {
      expect(can(owner, action, { ...memberRole, role: "owner" })).toBe(true);
      expect(can(admin, action, { ...memberRole, role: "admin" })).toBe(true);
      expect(can(person("org-1"), action, memberRole)).toBe(false);
      expect(can(agent("org-1"), action, { ...memberRole, role: "owner" })).toBe(false);
    }
  });
});
