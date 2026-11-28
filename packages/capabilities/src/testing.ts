import type { OrganizationGateway } from "./context";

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
