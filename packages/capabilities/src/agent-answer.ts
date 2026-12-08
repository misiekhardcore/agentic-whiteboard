import type { Refusal } from "@v2/contracts";

import { refusal } from "./result";

/**
 * The resource `authorize` hands an agent whose call is not the agent's to
 * perform. It carries no row, so authorizing an agent never loads one: an
 * account-owned action has nothing to load, and a port stubbed for an agent run
 * must not turn the answer into "that item could not be found".
 */
export const AGENT_CALL: unique symbol = Symbol("agent-call");

/**
 * Why the agent cannot take an account-owned action, held once per family. An
 * approval cannot supply the authority: it is one person answering for a change
 * inside a workspace, and none of these actions is that.
 */
const CANNOT = {
  billing:
    "The agent acts for one person. It cannot take custody of a payment method or sign a contract on the account's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.",
  organization:
    "These actions change who holds authority over the account, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or account deletion is not something a diff card can show or a later revert can restore.",
} as const;

/** One ordinary answer: the reason, the pages and controls, and the route. */
function answer(input: {
  reason: string;
  steps: readonly string[];
  route: string;
  action: string;
}): string {
  const steps = input.steps.map((step, index) => `${index + 1}. ${step}`).join(" ");

  return `I cannot do this for you. ${input.reason} What you can do: ${steps} Open ${input.route} and choose ${input.action}.`;
}

/**
 * What the agent says when a capability is not its to perform. It is content,
 * held in code beside the capabilities and versioned with the routes, never
 * written by the model: the agent relays it as the tool result.
 */
export const AGENT_ANSWERS = {
  "billing.read": answer({
    reason: CANNOT.billing,
    steps: [
      "Settings → Billing: the plan summary shows the plan, its seats, the period end and the credits left this period.",
      "Settings → Billing: View invoices lists every invoice the provider has issued for the account.",
    ],
    route: "/dashboard/billing",
    action: "Open Billing",
  }),
  "billing.checkout": answer({
    reason: CANNOT.billing,
    steps: [
      "Settings → Billing: press Upgrade to open the provider's checkout for the plan and the account's seats.",
      "Checkout: press Pay to start the subscription; the plan changes only when the provider confirms the payment.",
    ],
    route: "/dashboard/billing",
    action: "Open Billing",
  }),
  "billing.portal": answer({
    reason: CANNOT.billing,
    steps: [
      "Settings → Billing: press Manage card and cancellation to open the provider's portal for this account's subscription.",
      "Provider portal: press Cancel plan to end the subscription at the close of the paid period; access continues until that date.",
    ],
    route: "/dashboard/billing",
    action: "Open Billing",
  }),
  "organization.read": answer({
    reason: CANNOT.organization,
    steps: [
      "Settings → Organization → Members: the members list shows everyone in the account and the role each one holds.",
      "Settings → Organization: Pending invitations shows the offers that have not been accepted yet and when each one expires.",
    ],
    route: "/dashboard/organization",
    action: "Open Organization",
  }),
  "organization.create": answer({
    reason: CANNOT.organization,
    steps: [
      "Settings → Organization: the New organization form takes the name of the organization you will own.",
      "Settings → Organization: press Create organization to create it and make it the account you are acting in.",
    ],
    route: "/dashboard/organization",
    action: "Open Organization",
  }),
  "member.invite": answer({
    reason: CANNOT.organization,
    steps: [
      "Settings → Organization: the Invite someone form takes the address and the role the new member will hold.",
      "Settings → Organization: press Send invitation to email a link that expires in 48 hours and joins them with that role when they accept.",
    ],
    route: "/dashboard/organization",
    action: "Open Organization",
  }),
  "member.remove": answer({
    reason: CANNOT.organization,
    steps: [
      "Settings → Organization → Members: the row for the person shows their role and the controls you may use on it.",
      "Settings → Organization → Members: press Remove to take them out of the account immediately; the work they did stays.",
    ],
    route: "/dashboard/organization",
    action: "Open Organization",
  }),
  "member.changeRole": answer({
    reason: CANNOT.organization,
    steps: [
      "Settings → Organization → Members: the role select on their row offers Member or Admin for the person you may change.",
      "Settings → Organization → Members: press Save to change their role; only an owner grants or changes the owner role.",
    ],
    route: "/dashboard/organization",
    action: "Open Organization",
  }),
  "workspace.create":
    "A run is opened inside one workspace. Creating another container would let the model leave the scope the person started it in, so the person creates workspaces from the index.",
  "doc.connection":
    "Opening a document socket is the browser's handshake with the room owner. The agent reads and writes the document through the capabilities, never by holding a socket of its own.",
  "doc.save":
    "Saving now is the editor's own affordance (Ctrl+S). The agent's writes go through doc.append and doc.replace, which the room persists without asking the person to save.",
} as const;

/** A capability whose call an agent is answered instead of performed. */
export type AgentAnswer = keyof typeof AGENT_ANSWERS;

/**
 * The refusal `run` returns for an admitted agent call. It is an ordinary tool
 * result, so the model relays the words and no second surface is involved.
 */
export function agentAnswer(answer: AgentAnswer): Refusal {
  return refusal("forbidden", AGENT_ANSWERS[answer]);
}
