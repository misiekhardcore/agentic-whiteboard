import type { CapabilityContext } from "@v2/capabilities";

import { getDependencies } from "./dependencies";
import { organizationGateway } from "./identity/organization-gateway";
import type { SessionActor } from "./identity/types";
import { changesPublisher } from "./realtime/publisher";

export function capabilityContext(session: SessionActor, headers?: Headers): CapabilityContext {
  const dependencies = getDependencies();

  return {
    actor: session.actor,
    workspaces: dependencies.workspaces,
    rooms: dependencies.rooms,
    organizations: organizationGateway(headers),
    billing: dependencies.billing,
    threads: dependencies.threads,
    audit: dependencies.audit,
    publishChanges: changesPublisher(),
  };
}
