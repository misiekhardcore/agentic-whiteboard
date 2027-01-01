const ROOM_ID = "([A-Za-z0-9_-]{1,128})";

export const ROOM_ROUTES = {
  snapshot: new RegExp(`^/snapshot/${ROOM_ID}$`),
  apply: new RegExp(`^/apply/${ROOM_ID}$`),
  save: new RegExp(`^/save/${ROOM_ID}$`),
  revoke: new RegExp(`^/revoke/${ROOM_ID}$`),
  restore: new RegExp(`^/restore/${ROOM_ID}$`),
  presence: new RegExp(`^/presence/${ROOM_ID}$`),
  ack: new RegExp(`^/ack/${ROOM_ID}$`),
} as const;
