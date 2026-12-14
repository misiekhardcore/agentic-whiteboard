import { expect } from "vitest";

import type { CapabilityContext } from "./context";
import type { PortName } from "./ports";

export const auditMatching = (subject: Record<string, unknown>): unknown =>
  expect.objectContaining(subject);

function unavailable(): never {
  throw new Error("A port this capability did not name was touched.");
}

export const unavailablePorts: Required<Pick<CapabilityContext, PortName>> = {
  workspaces: {
    findById: unavailable,
    list: unavailable,
    countActive: unavailable,
    createWithinLimit: unavailable,
    restoreWithinLimit: unavailable,
    remove: unavailable,
    setArchived: unavailable,
    move: unavailable,
    update: unavailable,
  },
  rooms: {
    snapshot: unavailable,
    apply: unavailable,
    save: unavailable,
    revoke: unavailable,
    presence: unavailable,
    ack: unavailable,
  },
  organizations: {
    facts: unavailable,
    view: unavailable,
    membership: unavailable,
    member: unavailable,
    create: unavailable,
    invite: unavailable,
    remove: unavailable,
    changeRole: unavailable,
    rename: unavailable,
    setLogo: unavailable,
  },
  people: {
    profile: unavailable,
    updateProfile: unavailable,
    updatePreferences: unavailable,
    changePassword: unavailable,
    revokeSessions: unavailable,
    accounts: unavailable,
  },
  billing: {
    account: unavailable,
    records: unavailable,
    checkout: unavailable,
    portal: unavailable,
    reserveCredits: unavailable,
    settleRun: unavailable,
  },
  threads: {
    findById: unavailable,
    list: unavailable,
    create: unavailable,
    fork: unavailable,
    rename: unavailable,
    setArchived: unavailable,
    remove: unavailable,
  },
  media: {
    put: unavailable,
    read: unavailable,
    remove: unavailable,
  },
  mediaRows: {
    findById: unavailable,
    insert: unavailable,
    remove: unavailable,
  },
  audit: { record: unavailable },
};
