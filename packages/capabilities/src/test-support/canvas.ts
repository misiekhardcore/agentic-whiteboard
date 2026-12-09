import type { ApplyInput, ApplyResult, CanvasAction, RoomOwnerPort, RoomRef } from "@v2/contracts";

import type { CapabilityContext } from "../context";
import { unusedBilling, unusedOrganizations, unusedThreads, unusedWorkspaces } from "../testing";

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
    threads: unusedThreads,
  };
}

export type CanvasPort = {
  port: RoomOwnerPort;
  calls: ApplyInput[];
};

export function createCanvasPort(
  options: { apply?: (input: ApplyInput) => Promise<ApplyResult> | ApplyResult } = {},
): CanvasPort {
  const calls: ApplyInput[] = [];
  const room: RoomRef = { kind: "canvas", id: "ws-run", accountId: "account-1" };

  const port: RoomOwnerPort = {
    snapshot: () =>
      Promise.resolve({ room, revision: "rev-1", content: { shapes: [], bindings: [] } }),
    apply: async (input) => {
      calls.push(input);
      return options.apply?.(input) ?? { revision: "rev-2", applied: 1, mode: "server" };
    },
    save: () => Promise.resolve({ revision: "rev-1" }),
    revoke: () => Promise.resolve(),
    presence: () => Promise.resolve({ boards: 0 }),
  };

  return { port, calls };
}

export function actionOf(actionId: string): CanvasAction {
  return {
    actionId,
    shapes: [
      {
        id: "shape:card-1",
        typeName: "shape",
        type: "geo",
        x: 0,
        y: 0,
        rotation: 0,
        index: "a1",
        parentId: "page:page",
        isLocked: false,
        opacity: 1,
        meta: {},
        props: { w: 100, h: 100 },
      },
    ],
    bindings: [],
    remove: [],
  };
}
