import type { CapabilityContext } from "@v2/capabilities";

import { getDependencies } from "./dependencies";
import { organizationGateway } from "./identity/organization-gateway";
import type { SessionActor } from "./identity/types";
import { changesPublisher } from "./realtime/publisher";

/**
 * The context one request's capability calls share. The actor comes from the
 * session; the organization port closes over the same request's headers, so a
 * write is made as the person who asked for it; publication is scheduled after
 * the response, so a slow gateway never delays the call.
 */
export function capabilityContext(session: SessionActor, headers?: Headers): CapabilityContext {
  const dependencies = getDependencies();

  return {
    actor: session.actor,
    workspaces: dependencies.workspaces,
    rooms: dependencies.rooms,
    organizations: organizationGateway(headers),
    billing: dependencies.billing,
    publishChanges: changesPublisher(),
  };
}
