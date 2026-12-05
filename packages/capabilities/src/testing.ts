import type { BillingGateway } from "./billing/types";
import type { OrganizationGateway, WorkspaceReader } from "./context";

/**
 * A gateway that answers nothing. Tests of capabilities that never touch an
 * organization spread this into their context, so adding an account operation
 * cannot make them construct a fake they do not use.
 */
export const unusedOrganizations: OrganizationGateway = {
  facts: () => Promise.resolve(null),
  view: () => Promise.resolve(null),
  membership: () => Promise.resolve(null),
  member: () => Promise.resolve(null),
  create: () => Promise.reject(new Error("organization.create was not expected")),
  invite: () => Promise.reject(new Error("organization.invite was not expected")),
  remove: () => Promise.reject(new Error("organization.remove was not expected")),
  changeRole: () => Promise.reject(new Error("organization.changeRole was not expected")),
};

/**
 * A billing port that finds nothing and opens nothing. A test of a capability
 * that never touches billing spreads this into its context.
 */
export const unusedBilling: BillingGateway = {
  account: () => Promise.resolve(null),
  records: () =>
    Promise.resolve({ entitlement: null, subscription: null, paymentFailure: null, invoices: [] }),
  checkout: () => Promise.reject(new Error("billing.checkout was not expected")),
  portal: () => Promise.reject(new Error("billing.portal was not expected")),
};

/**
 * A workspace port that finds nothing and writes nothing. A test overlays the
 * one method its capability uses, so a new method on the port never leaves a
 * fake describing behaviour the test did not ask for.
 */
export const unusedWorkspaces: WorkspaceReader = {
  findById: () => Promise.resolve(null),
  listForAccount: () => Promise.resolve([]),
  create: () => Promise.reject(new Error("workspace.create was not expected")),
  setArchived: () => Promise.reject(new Error("workspace.setArchived was not expected")),
};
