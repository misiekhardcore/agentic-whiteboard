import { describe, expect, it } from "vitest";

import type { Actor } from "./actor";
import { CHANGE_KEYS, changesByTopic, topicForOrganization } from "./changes";

const personInOrganization: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "org-9",
};
const personInPersonalOrganization: Actor = {
  memberId: "member-1",
  type: "user",
  userId: "user-1",
  organizationId: "user-1",
};
const agent: Actor = {
  memberId: "member-1",
  type: "agent",
  runId: "run-1",
  organizationId: "org-9",
  requestedByUserId: "user-1",
};

describe("changesByTopic", () => {
  it("sends a person change to the person's own topic, whoever acts", () => {
    const change = { key: CHANGE_KEYS.organization, scope: "person" as const };

    expect(changesByTopic([change], personInOrganization)).toEqual([
      { topic: "app:user:user-1", keys: [CHANGE_KEYS.organization] },
    ]);
    expect(changesByTopic([change], agent)).toEqual([
      { topic: "app:user:user-1", keys: [CHANGE_KEYS.organization] },
    ]);
  });

  it("sends an organization change to the organization when one is active", () => {
    expect(
      changesByTopic(
        [{ key: CHANGE_KEYS.workspaces, scope: "organization" }],
        personInOrganization,
      ),
    ).toEqual([{ topic: "app:org:org-9", keys: [CHANGE_KEYS.workspaces] }]);
    expect(changesByTopic([{ key: CHANGE_KEYS.workspaces, scope: "organization" }], agent)).toEqual(
      [{ topic: "app:org:org-9", keys: [CHANGE_KEYS.workspaces] }],
    );
  });

  it("sends an organization change to the person when the organization is personal", () => {
    expect(
      changesByTopic(
        [{ key: CHANGE_KEYS.workspaces, scope: "organization" }],
        personInPersonalOrganization,
      ),
    ).toEqual([{ topic: "app:user:user-1", keys: [CHANGE_KEYS.workspaces] }]);
  });

  it("deduplicates keys per topic and keeps the order they were declared in", () => {
    expect(
      changesByTopic(
        [
          { key: CHANGE_KEYS.workspaces, scope: "organization" },
          { key: CHANGE_KEYS.organization, scope: "person" },
          { key: CHANGE_KEYS.workspaces, scope: "organization" },
          { key: CHANGE_KEYS.workspace("ws-1"), scope: "organization" },
        ],
        personInOrganization,
      ),
    ).toEqual([
      { topic: "app:org:org-9", keys: [CHANGE_KEYS.workspaces, "workspace:ws-1"] },
      { topic: "app:user:user-1", keys: [CHANGE_KEYS.organization] },
    ]);
  });

  it("publishes nothing for a call that changed nothing", () => {
    expect(changesByTopic([], personInOrganization)).toEqual([]);
  });
});

describe("topicForOrganization", () => {
  it("uses the organization topic for a shared organization and the person topic for a personal one", () => {
    expect(topicForOrganization("org-9", "user-1")).toBe("app:org:org-9");
    expect(topicForOrganization("user-1", "user-1")).toBe("app:user:user-1");
  });
});

describe("CHANGE_KEYS", () => {
  it("names the datasets the app re-reads, and the per-workspace shape", () => {
    expect(CHANGE_KEYS.workspaces).toBe("workspaces");
    expect(CHANGE_KEYS.organization).toBe("organization");
    expect(CHANGE_KEYS.workspace("ws-1")).toBe("workspace:ws-1");
  });
});
