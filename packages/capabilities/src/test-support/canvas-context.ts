import type { RoomOwnerPort } from "@v2/contracts";

import type { CapabilityContext } from "../context";

/** The kernel context a verb test needs: one workspace and the canvas port. */
export function contextFor(
  rooms: RoomOwnerPort,
  options: { archived?: boolean } = {},
): CapabilityContext {
  return {
    actor: { type: "user", userId: "user-1", accountId: "account-1" },
    workspaces: {
      findById: (id) =>
        Promise.resolve(
          id === "ws-run"
            ? {
                id,
                name: "Demo workspace",
                accountId: "account-1",
                docRoomId: "doc-1",
                archived: options.archived ?? false,
              }
            : null,
        ),
      listForAccount: () => Promise.reject(new Error("The verb test does not list workspaces.")),
      create: () => Promise.reject(new Error("The verb test does not create workspaces.")),
    },
    rooms,
    organizations: {
      facts: () => Promise.resolve(null),
      view: () => Promise.resolve(null),
      membership: () => Promise.resolve(null),
      member: () => Promise.resolve(null),
      create: () => Promise.reject(new Error("organization.create was not expected")),
      invite: () => Promise.reject(new Error("organization.invite was not expected")),
      remove: () => Promise.reject(new Error("organization.remove was not expected")),
      changeRole: () => Promise.reject(new Error("organization.changeRole was not expected")),
    },
    billing: {
      account: () => Promise.resolve(null),
      records: () =>
        Promise.resolve({
          entitlement: null,
          subscription: null,
          paymentFailure: null,
          invoices: [],
        }),
      checkout: () => Promise.reject(new Error("billing.checkout was not expected")),
      portal: () => Promise.reject(new Error("billing.portal was not expected")),
    },
  };
}
