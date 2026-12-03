import type {
  ApplyInput,
  ApplyResult,
  CanvasAction,
  RoomOwnerPort,
  RoomRef,
  Snapshot,
} from "@v2/contracts";

/**
 * The seam a verb capability is tested at is `RoomOwnerPort`: the capability
 * owns the intent it sends and the result it maps, not the records. Tests open
 * a real room in `apps/collab`; this double stands in for the wire.
 */
export type CanvasPort = {
  port: RoomOwnerPort;
  calls: ApplyInput[];
  applied: string[];
};

export function createCanvasPort(
  options: {
    snapshot?: Snapshot;
    apply?: (input: ApplyInput) => Promise<ApplyResult> | ApplyResult;
    boards?: number;
    actionState?: (actionId: string) => Promise<boolean> | boolean;
  } = {},
): CanvasPort {
  const calls: ApplyInput[] = [];
  const applied: string[] = [];
  const room: RoomRef = { kind: "canvas", id: "ws-run", accountId: "account-1" };

  const port: RoomOwnerPort = {
    snapshot: () =>
      Promise.resolve(
        options.snapshot ?? { room, revision: "rev-1", content: { shapes: [], bindings: [] } },
      ),
    apply: async (input) => {
      calls.push(input);
      const result = options.apply?.(input) ?? {
        revision: "rev-2",
        applied: 1,
        mode: "server" as const,
      };
      return Promise.resolve(result);
    },
    save: () => Promise.resolve({ revision: "rev-1" }),
    revoke: () => Promise.resolve(),
    presence: () => Promise.resolve({ boards: options.boards ?? 0 }),
    ack: (_room, input) => {
      applied.push(input.actionId);
      return Promise.resolve({ applied: true, revision: input.revision });
    },
    actionState: async (_room, actionId) => ({
      applied: await Promise.resolve(options.actionState?.(actionId) ?? true),
      revision: 2,
    }),
  };

  return { port, calls, applied };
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
