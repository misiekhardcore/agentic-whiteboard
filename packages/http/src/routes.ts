const ROOM_ID = "([A-Za-z0-9_-]{1,128})";
const ACTION_ID = "([A-Za-z0-9_-]{1,80})";

/**
 * The doors every room owner service answers, with the room id as the first
 * match. The document and canvas services expose the same contract, so the
 * paths are declared once rather than restated per service.
 */
export const ROOM_ROUTES = {
  snapshot: new RegExp(`^/snapshot/${ROOM_ID}$`),
  apply: new RegExp(`^/apply/${ROOM_ID}$`),
  save: new RegExp(`^/save/${ROOM_ID}$`),
  revoke: new RegExp(`^/revoke/${ROOM_ID}$`),
  presence: new RegExp(`^/presence/${ROOM_ID}$`),
  ack: new RegExp(`^/ack/${ROOM_ID}$`),
  action: new RegExp(`^/actions/${ROOM_ID}/${ACTION_ID}$`),
} as const;
