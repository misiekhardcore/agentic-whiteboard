/**
 * The resource `authorize` hands an agent whose call is not the agent's to
 * perform. It carries no row, so authorizing an agent never loads one: an
 * account-owned action has nothing to load, and a port stubbed for an agent run
 * must not turn the answer into "that item could not be found".
 */
export const AGENT_CALL: unique symbol = Symbol("agent-call");

/**
 * What the agent says when a capability is not its to perform: one markdown
 * answer per capability, keyed by its name. It is content, held in code beside
 * the capabilities and versioned with the routes, never written by the model:
 * the capability returns it as the refusal's `error` and the model relays it.
 */
export const AGENT_ANSWERS = {
  "billing.read": `I cannot do this for you. The agent acts for one person. It cannot take custody of a payment method or sign a contract on the account's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.

What you can do:

1. Open **Settings → Billing**: the plan summary shows the plan, its seats, the period end and the credits left this period.
2. On **Settings → Billing**, **View invoices** lists every invoice the provider has issued for the account.

Open [Billing](/dashboard/billing).`,

  "billing.checkout": `I cannot do this for you. The agent acts for one person. It cannot take custody of a payment method or sign a contract on the account's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.

What you can do:

1. Open **Settings → Billing** and press **Upgrade** to open the provider's checkout for the plan and the account's seats.
2. In **Checkout**, press **Pay** to start the subscription; the plan changes only when the provider confirms the payment.

Open [Billing](/dashboard/billing).`,

  "billing.portal": `I cannot do this for you. The agent acts for one person. It cannot take custody of a payment method or sign a contract on the account's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.

What you can do:

1. Open **Settings → Billing** and press **Manage card and cancellation** to open the provider's portal for this account's subscription.
2. In the **provider portal**, press **Cancel plan** to end the subscription at the close of the paid period; access continues until that date.

Open [Billing](/dashboard/billing).`,

  "organization.read": `I cannot do this for you. These actions change who holds authority over the account, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or account deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization → Members**: the members list shows everyone in the account and the role each one holds.
2. On **Settings → Organization**, **Pending invitations** shows the offers that have not been accepted yet and when each one expires.

Open [Organization](/dashboard/organization).`,

  "organization.create": `I cannot do this for you. These actions change who holds authority over the account, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or account deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization**: the **New organization** form takes the name of the organization you will own.
2. Press **Create organization** to create it and make it the account you are acting in.

Open [Organization](/dashboard/organization).`,

  "member.invite": `I cannot do this for you. These actions change who holds authority over the account, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or account deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization**: the **Invite someone** form takes the address and the role the new member will hold.
2. Press **Send invitation** to email a link that expires in 48 hours and joins them with that role when they accept.

Open [Organization](/dashboard/organization).`,

  "member.remove": `I cannot do this for you. These actions change who holds authority over the account, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or account deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization → Members**: the row for the person shows their role and the controls you may use on it.
2. Press **Remove** to take them out of the account immediately; the work they did stays.

Open [Organization](/dashboard/organization).`,

  "member.changeRole": `I cannot do this for you. These actions change who holds authority over the account, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or account deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization → Members**: the role select on their row offers **Member** or **Admin** for the person you may change.
2. Press **Save** to change their role; only an owner grants or changes the owner role.

Open [Organization](/dashboard/organization).`,

  "workspace.create":
    "A run is opened inside one workspace. Creating another container would let the model leave the scope the person started it in, so the person creates workspaces from the index.",
  "doc.connection":
    "Opening a document socket is the browser's handshake with the room owner. The agent reads and writes the document through the capabilities, never by holding a socket of its own.",
  "doc.save":
    "Saving now is the editor's own affordance (Ctrl+S). The agent's writes go through doc.append and doc.replace, which the room persists without asking the person to save.",
} as const;
