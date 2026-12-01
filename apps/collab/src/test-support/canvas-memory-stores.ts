import type { JsonValue } from "@v2/contracts";

export type CanvasMemoryStores = {
  rooms: Set<string>;
  state: Map<string, JsonValue>;
  revisions: Map<string, number>;
  revoked: Set<string>;
  applied: Map<string, Map<string, number>>;
  holders: Map<string, string>;
};

export function canvasMemoryStores(): CanvasMemoryStores {
  return {
    rooms: new Set(),
    state: new Map(),
    revisions: new Map(),
    revoked: new Set(),
    applied: new Map(),
    holders: new Map(),
  };
}
