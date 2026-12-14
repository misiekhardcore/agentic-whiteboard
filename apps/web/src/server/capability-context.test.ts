import {
  unusedBilling,
  unusedOrganizations,
  unusedPeople,
  unusedThreads,
  unusedWorkspaces,
} from "@v2/capabilities/testing";
import type { ChangeBatch } from "@v2/contracts";
import { createInMemoryRoomOwner, unconfiguredMediaStorage } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { AppDependencies } from "./dependencies";
import type { SessionActor } from "./identity/types";

const session: SessionActor = {
  actor: { type: "user", userId: "user-1", accountId: "account-1" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  account: { id: "account-1", organizationId: "account-1", name: "Demo account" },
  role: "owner",
};

const dependencies: AppDependencies = {
  workspaces: unusedWorkspaces,
  rooms: createInMemoryRoomOwner(),
  organizations: unusedOrganizations,
  people: unusedPeople,
  billing: unusedBilling,
  threads: unusedThreads,
  media: unconfiguredMediaStorage(),
  mediaRows: {
    findById: () => Promise.resolve(null),
    insert: () => Promise.reject(new Error("media insert was not expected")),
    remove: () => Promise.reject(new Error("media remove was not expected")),
  },
  audit: { record: () => Promise.resolve() },
};

const shared = vi.hoisted(() => ({
  organizations: { facts: () => Promise.resolve({ emailVerified: true, ownedOrganizations: 0 }) },
  people: { accounts: () => Promise.resolve([]) },
  published: [] as ChangeBatch[][],
  sentHeaders: [] as (Headers | undefined)[],
  publish: (batches: readonly ChangeBatch[]) => {
    shared.published.push([...batches]);
  },
}));

vi.mock("@/src/server/dependencies", () => ({
  getDependencies: () => dependencies,
}));

vi.mock("@/src/server/identity/organization-gateway", () => ({
  organizationGateway: (headers?: Headers) => {
    shared.sentHeaders.push(headers);

    return shared.organizations;
  },
}));

vi.mock("@/src/server/identity/people-gateway", () => ({
  peopleGateway: () => shared.people,
}));

vi.mock("@/src/server/realtime/publisher", () => ({
  changesPublisher: () => shared.publish,
}));

const { capabilityContext } = await import("./capability-context");

const headers = new Headers({ cookie: "session=abc" });

describe("capabilityContext", () => {
  it("builds one shape that every capability call shares", () => {
    const context = capabilityContext(session, headers);

    expect(context).toEqual({
      actor: session.actor,
      workspaces: dependencies.workspaces,
      rooms: dependencies.rooms,
      organizations: shared.organizations,
      people: shared.people,
      billing: dependencies.billing,
      threads: dependencies.threads,
      media: dependencies.media,
      mediaRows: dependencies.mediaRows,
      audit: dependencies.audit,
      publishChanges: shared.publish,
    });
    expect(shared.sentHeaders).toEqual([headers]);
  });

  it("publishes through the port an open tab listens on", () => {
    const context = capabilityContext(session, headers);

    context.publishChanges?.([{ topic: "app:org:account-1", keys: ["workspace:ws-1"] }]);

    expect(shared.published).toEqual([[{ topic: "app:org:account-1", keys: ["workspace:ws-1"] }]]);
  });
});
