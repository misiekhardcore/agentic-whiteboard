import { expect } from "vitest";

import type { BillingGateway } from "./billing/types";
import type {
  ChatThreadReader,
  OrganizationGateway,
  PersonGateway,
  WorkspaceReader,
} from "./context";

export const auditMatching = (subject: Record<string, unknown>): unknown =>
  expect.objectContaining(subject);

export const unusedOrganizations: OrganizationGateway = {
  facts: () => Promise.resolve(null),
  view: () => Promise.resolve(null),
  membership: () => Promise.resolve(null),
  member: () => Promise.resolve(null),
  create: () => Promise.reject(new Error("organization.create was not expected")),
  invite: () => Promise.reject(new Error("organization.invite was not expected")),
  remove: () => Promise.reject(new Error("organization.remove was not expected")),
  changeRole: () => Promise.reject(new Error("organization.changeRole was not expected")),
  rename: () => Promise.reject(new Error("organization.rename was not expected")),
  setLogo: () => Promise.reject(new Error("organization.setLogo was not expected")),
};

export const unusedPeople: PersonGateway = {
  profile: () => Promise.resolve(null),
  updateProfile: () => Promise.reject(new Error("profile.update was not expected")),
  updatePreferences: () => Promise.reject(new Error("preferences.update was not expected")),
  changePassword: () => Promise.reject(new Error("password.change was not expected")),
  revokeSessions: () => Promise.reject(new Error("session.revokeAll was not expected")),
  accounts: () => Promise.resolve([]),
};

export const unusedBilling: BillingGateway = {
  account: () => Promise.resolve(null),
  records: () =>
    Promise.resolve({
      entitlement: null,
      credits: { used: 0, reserved: 0 },
      subscription: null,
      paymentFailure: null,
      invoices: [],
    }),
  checkout: () => Promise.reject(new Error("billing.checkout was not expected")),
  portal: () => Promise.reject(new Error("billing.portal was not expected")),
  reserveCredits: () => Promise.reject(new Error("run.reserve was not expected")),
  settleRun: () => Promise.reject(new Error("run.settle was not expected")),
};

export const unusedWorkspaces: WorkspaceReader = {
  findById: () => Promise.resolve(null),
  list: () => Promise.resolve([]),
  countActive: () => Promise.resolve(0),
  createWithinLimit: () => Promise.reject(new Error("workspace.create was not expected")),
  restoreWithinLimit: () => Promise.reject(new Error("workspace.restore was not expected")),
  remove: () => Promise.reject(new Error("workspace.delete was not expected")),
  setArchived: () => Promise.reject(new Error("workspace.setArchived was not expected")),
  move: () => Promise.reject(new Error("workspace.move was not expected")),
  update: () => Promise.reject(new Error("workspace.update was not expected")),
};

export const unusedThreads: ChatThreadReader = {
  findById: () => Promise.resolve(null),
  list: () => Promise.resolve({ threads: [], nextCursor: null, total: 0 }),
  create: () => Promise.reject(new Error("chat.thread.create was not expected")),
  fork: () => Promise.reject(new Error("chat.thread.branch was not expected")),
  rename: () => Promise.reject(new Error("chat.thread.rename was not expected")),
  setArchived: () => Promise.reject(new Error("chat.thread.archive was not expected")),
  remove: () => Promise.reject(new Error("chat.thread.delete was not expected")),
};
