import type { RoomOwnerPort } from "@v2/contracts";

import type { CapabilityContext } from "../context";
import { unusedBilling, unusedOrganizations, unusedWorkspaces } from "../testing";

/** The kernel context a verb test needs: one workspace and the canvas port. */
export function contextFor(
  rooms: RoomOwnerPort,
  options: { archived?: boolean } = {},
): CapabilityContext {
  const workspace = {
    id: "ws-run",
    name: "Demo workspace",
    accountId: "account-1",
    docRoomId: "doc-1",
    archived: options.archived ?? false,
  };

  return {
    actor: { type: "user", userId: "user-1", accountId: "account-1" },
    workspaces: {
      ...unusedWorkspaces,
      findById: (id) => Promise.resolve(id === workspace.id ? workspace : null),
    },
    rooms,
    organizations: unusedOrganizations,
    billing: unusedBilling,
  };
}
