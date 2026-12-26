import { absentPorts } from "@v2/capabilities";
import type { ChangeBatch } from "@v2/contracts";
import { createInMemoryRoomOwner, unconfiguredMediaStorage } from "@v2/contracts/testing";
import { describe, expect, it, vi } from "vitest";

import type { AppDependencies } from "./dependencies";
import type { SessionActor } from "./identity/types";

const session: SessionActor = {
  actor: { memberId: "member-1", type: "user", userId: "user-1", organizationId: "org-1" },
  person: { name: "Ada", email: "ada@example.com", emailVerified: true },
  organization: { id: "org-1", name: "Demo organization", personal: false },
  role: "owner",
};

const dependencies: AppDependencies = {
  ...absentPorts,
  rooms: createInMemoryRoomOwner(),
  media: unconfiguredMediaStorage(),
  mediaRows: {
    ...absentPorts.mediaRows,
    findById: () => Promise.resolve(null),
  },
  audit: { record: () => Promise.resolve() },
};

const shared = vi.hoisted(() => {
  const published: ChangeBatch[][] = [];
  const sentHeaders: (Headers | undefined)[] = [];

  return {
    organizations: { facts: () => Promise.resolve({ emailVerified: true, ownedOrganizations: 0 }) },
    people: { organizations: () => Promise.resolve([]) },
    published,
    sentHeaders,
    publish: (batches: readonly ChangeBatch[]) => {
      published.push([...batches]);
    },
  };
});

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
      queues: dependencies.queues,
      media: dependencies.media,
      mediaRows: dependencies.mediaRows,
      activity: absentPorts.activity,
      activities: absentPorts.activities,
      activityReader: absentPorts.activityReader,
      activitiesReader: absentPorts.activitiesReader,
      help: absentPorts.help,
      audit: dependencies.audit,
      publishChanges: shared.publish,
    });
    expect(shared.sentHeaders).toEqual([headers]);
  });

  it("publishes through the port an open tab listens on", () => {
    const context = capabilityContext(session, headers);

    context.publishChanges?.([{ topic: "app:org:org-1", keys: ["workspace:ws-1"] }]);

    expect(shared.published).toEqual([[{ topic: "app:org:org-1", keys: ["workspace:ws-1"] }]]);
  });
});
