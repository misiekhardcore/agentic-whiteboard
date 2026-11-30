import { describe, expect, it } from "vitest";

import type { Actor } from "./actor";
import { CHANGE_KEYS, changesByTopic } from "./changes";

const personInOrganization: Actor = { type: "user", userId: "user-1", accountId: "account-9" };
const personInPersonalAccount: Actor = { type: "user", userId: "user-1", accountId: "user-1" };
const agent: Actor = {
  type: "agent",
  runId: "run-1",
  accountId: "account-9",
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

  it("sends an account change to the organization when one is active", () => {
    expect(
      changesByTopic([{ key: CHANGE_KEYS.workspaces, scope: "account" }], personInOrganization),
    ).toEqual([{ topic: "app:org:account-9", keys: [CHANGE_KEYS.workspaces] }]);
    expect(changesByTopic([{ key: CHANGE_KEYS.workspaces, scope: "account" }], agent)).toEqual([
      { topic: "app:org:account-9", keys: [CHANGE_KEYS.workspaces] },
    ]);
  });

  it("sends an account change to the person when the account is personal", () => {
    // A personal account's id is the person's, so there is no organization
    // topic to publish to and the person's own topic is the account topic.
    expect(
      changesByTopic([{ key: CHANGE_KEYS.workspaces, scope: "account" }], personInPersonalAccount),
    ).toEqual([{ topic: "app:user:user-1", keys: [CHANGE_KEYS.workspaces] }]);
  });

  it("deduplicates keys per topic and keeps the order they were declared in", () => {
    expect(
      changesByTopic(
        [
          { key: CHANGE_KEYS.workspaces, scope: "account" },
          { key: CHANGE_KEYS.organization, scope: "person" },
          { key: CHANGE_KEYS.workspaces, scope: "account" },
          { key: CHANGE_KEYS.workspace("ws-1"), scope: "account" },
        ],
        personInOrganization,
      ),
    ).toEqual([
      { topic: "app:org:account-9", keys: [CHANGE_KEYS.workspaces, "workspace:ws-1"] },
      { topic: "app:user:user-1", keys: [CHANGE_KEYS.organization] },
    ]);
  });

  it("publishes nothing for a call that changed nothing", () => {
    expect(changesByTopic([], personInOrganization)).toEqual([]);
  });
});

describe("CHANGE_KEYS", () => {
  it("names the datasets the app re-reads, and the per-workspace shape", () => {
    expect(CHANGE_KEYS.workspaces).toBe("workspaces");
    expect(CHANGE_KEYS.organization).toBe("organization");
    expect(CHANGE_KEYS.workspace("ws-1")).toBe("workspace:ws-1");
  });
});
