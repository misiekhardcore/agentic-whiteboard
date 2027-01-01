export const AGENT_CALL: unique symbol = Symbol("agent-call");

export const AGENT_ANSWERS = {
  billing_read: `I cannot do this for you. The agent acts for one person. It cannot take custody of a payment method or sign a contract on the organization's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.

What you can do:

1. Open **Settings → Billing**: the plan summary shows the plan, its seats, the period end and the credits left this period.
2. On **Settings → Billing**, **View invoices** lists every invoice the provider has issued for the organization.

Open [Billing](/dashboard/billing).`,

  billing_checkout: `I cannot do this for you. The agent acts for one person. It cannot take custody of a payment method or sign a contract on the organization's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.

What you can do:

1. Open **Settings → Billing** and press **Upgrade** to open the provider's checkout for the plan and the organization's seats.
2. In **Checkout**, press **Pay** to start the subscription; the plan changes only when the provider confirms the payment.

Open [Billing](/dashboard/billing).`,

  billing_portal: `I cannot do this for you. The agent acts for one person. It cannot take custody of a payment method or sign a contract on the organization's behalf, and an approval cannot lend that authority: an owner who approves may still not be spending their own money, and a wrong charge is not a diff a later revert can undo.

What you can do:

1. Open **Settings → Billing** and press **Manage card and cancellation** to open the provider's portal for this organization's subscription.
2. In the **provider portal**, press **Cancel plan** to end the subscription at the close of the paid period; access continues until that date.

Open [Billing](/dashboard/billing).`,

  organization_read: `I cannot do this for you. These actions change who holds authority over the organization, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or organization deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization → Members**: the members list shows everyone in the organization and the role each one holds.
2. On **Settings → Organization**, **Pending invitations** shows the offers that have not been accepted yet and when each one expires.

Open [Organization](/dashboard/organization).`,

  organization_create: `I cannot do this for you. These actions change who holds authority over the organization, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or organization deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization**: the **New organization** form takes the name of the organization you will own.
2. Press **Create organization** to create it and make it the organization you are acting in.

Open [Organization](/dashboard/organization).`,

  member_invite: `I cannot do this for you. These actions change who holds authority over the organization, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or organization deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization**: the **Invite someone** form takes the address and the role the new member will hold.
2. Press **Send invitation** to email a link that expires in 48 hours and joins them with that role when they accept.

Open [Organization](/dashboard/organization).`,

  member_remove: `I cannot do this for you. These actions change who holds authority over the organization, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or organization deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization → Members**: the row for the person shows their role and the controls you may use on it.
2. Press **Remove** to take them out of the organization immediately; the work they did stays.

Open [Organization](/dashboard/organization).`,

  member_changeRole: `I cannot do this for you. These actions change who holds authority over the organization, not what is in a workspace. The approver is not the person the action is about, and an ownership transfer or organization deletion is not something a diff card can show or a later revert can restore.

What you can do:

1. Open **Settings → Organization → Members**: the role select on their row offers **Member** or **Admin** for the person you may change.
2. Press **Save** to change their role; only an owner grants or changes the owner role.

Open [Organization](/dashboard/organization).`,

  profile_read: `I cannot do this for you. The profile belongs to the person themselves, and I act as a tool inside their turn rather than as them.

What you can do:

1. Open **Settings → Profile** to read and change your display name and picture.
2. Open **Settings → Preferences** to choose the theme and the time zone.

Open [Settings](/dashboard/settings).`,

  profile_update: `I cannot do this for you. Your name and picture are yours, and I do not edit the person I am acting for.

What you can do:

1. Open **Settings → Profile** and change the **Display name** or choose a new **Picture**.
2. Press **Save profile**; the header, the comment author line and the audit rows read the new name.

Open [Settings](/dashboard/settings).`,

  preferences_update: `I cannot do this for you. A preference belongs to the person and follows them to every device, so I do not set it from inside a conversation.

What you can do:

1. Open **Settings → Preferences** and choose **Light**, **Dark** or **System** under **Theme**.
2. Choose your **Time zone** and press **Save preferences**.
3. Use **Read agent replies aloud** and **Voice** in the same section to choose whether replies are read and which browser voice reads them.

Open [Settings](/dashboard/settings).`,

  password_change: `I cannot do this for you. A password is a secret the person types, and I never see or choose one.

What you can do:

1. Open **Settings → Profile** and enter the **Current password** and the **New password**.
2. Press **Change password**; every other session ends.

Open [Settings](/dashboard/settings).`,

  session_revokeAll: `I cannot do this for you. Ending sessions signs the person out everywhere, including the browser this conversation runs in.

What you can do:

1. Open **Settings → Profile** and press **Sign out everywhere**.
2. Sign in again on the device you want to keep.

Open [Settings](/dashboard/settings).`,

  organization_list: `I cannot do this for you. Choosing which organization to act in is the person's own decision, and I act in exactly one organization per run.

What you can do:

1. Open the **organization switcher** in the header above.
2. Pick an organization; the product re-scopes on the next navigation and remembers the last one.

Open [Organization](/dashboard/organization).`,

  organization_update: `I cannot do this for you. The organization's name and picture describe who holds authority over it, not what is in a workspace, and only its owner or an admin may change them.

What you can do:

1. Open **Settings → Organization** and change the **Organization name** or its **Logo**.
2. Press **Save organization**; only an owner renames the organization, and its address stays the same.

Open [Organization](/dashboard/organization).`,

  organization_secret_read: `I cannot do this for you. The organization's secrets name the chat and title providers and hold their masked API keys, and I act inside a turn rather than as its owner or admin.

What you can do:

1. Open **Settings → Organization → Secrets** to see the chat and title providers, model names and masked keys.
2. Ask an owner or admin to save a secret if it needs to change.

Open [Organization](/dashboard/organization).`,

  organization_secret_write: `I cannot do this for you. The organization's secrets carry its provider API keys, and only an owner or admin may save them.

What you can do:

1. Open **Settings → Organization → Secrets** and choose the chat or title secret.
2. Choose the **Provider**, enter the **Base URL** and **Model name**, and enter the API key or leave it empty to keep the stored key, then press **Save secret**.

Open [Organization](/dashboard/organization).`,

  chat_thread_branch: `I cannot do this for you. I answer inside a conversation, so I cannot copy the chat I am running in into another one. A branch is the person's own thread, and only they choose where it starts.

What you can do:

1. Open the **chat actions** in the chat header, then hover a message in the **conversation** and open its **chat message actions**.
2. Choose **Branch** on a reply to start a new chat through it, or on one of your own prompts to branch with that text ready to edit.

Open [Dashboard](/dashboard).`,

  chat_thread_create: `I cannot do this for you. I answer inside a conversation, so I cannot create the chat I am running in. A thread is the container this turn happens in, and only the person it belongs to creates one.

What you can do:

1. Open the **chat actions** in the chat header.
2. Press **New chat** to start a thread in the workspace you are looking at, or with no workspace.

Open [Dashboard](/dashboard).`,

  chat_thread_list: `I cannot do this for you. I answer inside a conversation, so I cannot list the chats around the one I am running in. The history belongs to the person, and only they read it.

What you can do:

1. Open the **chat actions** in the chat header and read the **History** list, newest first.
2. Open a thread to continue it, or the **Archived** section to restore one.

Open [Dashboard](/dashboard).`,

  chat_thread_read: `I cannot do this for you. I answer inside a conversation, so I cannot open a different chat for you. A transcript belongs to the person whose chat it is.

What you can do:

1. Open the **chat actions** in the chat header.
2. Pick a thread in the **History** list to load it from its checkpoint.

Open [Dashboard](/dashboard).`,

  chat_thread_archive: `I cannot do this for you. I answer inside a conversation, so I cannot archive the chat I am running in. Archiving hides a thread and schedules its deletion thirty days later.

What you can do:

1. Open the **chat actions** in the chat header.
2. Press **Archive** to hide the thread; the **Archived** section keeps it readable for thirty days.

Open [Dashboard](/dashboard).`,

  chat_thread_restore: `I cannot do this for you. I answer inside a conversation, so I cannot restore the chat I am running in. Restoring clears the archive and the deletion date it scheduled.

What you can do:

1. Open the **chat actions** in the chat header.
2. In the **Archived** section, press **Restore** on the thread you want back.

Open [Dashboard](/dashboard).`,

  chat_thread_delete: `I cannot do this for you. I answer inside a conversation, so I cannot delete the chat I am running in. Deleting removes the thread and its transcript together, with no undo.

What you can do:

1. Open the **chat actions** in the chat header.
2. Press **Delete**, then confirm the thread it names.

Open [Dashboard](/dashboard).`,

  chat_queue_list: `I cannot do this for you. I answer inside a conversation, so I cannot read the prompts waiting around the turn I am running in. The queue belongs to the person's chat and only they see it.

What you can do:

1. Open the **prompt queue** above the composer in the **chat panel**.
2. Press **Resume** to let the queued prompts run when the current turn ends.

Open [Dashboard](/dashboard).`,

  chat_queue_add: `I cannot do this for you. I answer inside a conversation, so I cannot queue prompts for the person. Only they choose what the chat sends next.

What you can do:

1. Type the next prompt in the **chat panel** while I am working and press **Queue prompt**.
2. Open the **prompt queue** above the composer to edit, reorder or remove it.

Open [Dashboard](/dashboard).`,

  chat_queue_edit: `I cannot do this for you. The prompts waiting in the **prompt queue** belong to the person, and I do not rewrite what they ask next.

What you can do:

1. Open the **prompt queue** above the composer in the **chat panel**.
2. Open the **...** menu on the prompt and choose **Edit**.

Open [Dashboard](/dashboard).`,

  chat_queue_remove: `I cannot do this for you. The prompts waiting in the **prompt queue** belong to the person, and only they remove one.

What you can do:

1. Open the **prompt queue** above the composer in the **chat panel**.
2. Open the **...** menu on the prompt and choose **Remove**.

Open [Dashboard](/dashboard).`,

  chat_queue_reorder: `I cannot do this for you. The order of the **prompt queue** is the person's choice of what to ask next.

What you can do:

1. Open the **prompt queue** above the composer in the **chat panel**.
2. Drag a prompt by its handle to its new place.

Open [Dashboard](/dashboard).`,

  chat_queue_sendNow: `I cannot do this for you. Choosing which queued prompt runs next is the person's decision.

What you can do:

1. Open the **prompt queue** above the composer in the **chat panel**.
2. Open the **...** menu on the prompt and choose **Send now**.

Open [Dashboard](/dashboard).`,

  chat_queue_resume: `I cannot do this for you. Starting a paused **prompt queue** is the person's decision, so I do not resume it on my own.

What you can do:

1. Open the **prompt queue** above the composer in the **chat panel**.
2. Press **Resume** to send its next prompt when the current turn ends.

Open [Dashboard](/dashboard).`,

  chat_queue_pause: `I cannot do this for you. Pausing the **prompt queue** is the person's decision.

What you can do:

1. Open the **prompt queue** above the composer in the **chat panel**.
2. Press **Stop** while a turn runs to pause the queue.

Open [Dashboard](/dashboard).`,

  run_budget: `I cannot do this for you. A run's credit budget belongs to the person who starts it, and the agent never charges an organization's credits.

What you can do:

1. Open the **chat panel**: its header shows the credits used, reserved and left until the reset date.
2. When the credits are spent, the composer names the reset date and links to **Billing** to upgrade.

Open [Billing](/dashboard/billing).`,

  run_reserve: `I cannot do this for you. The agent reports the tokens it used; it never reserves or charges credits. The app that starts the run holds its reservation.

What you can do:

1. Open the **chat panel** and send your message; the app reserves the run's credits before it starts.
2. Open **Settings → Billing** to raise the limit if the composer says the credits are spent.

Open [Billing](/dashboard/billing).`,

  run_settle: `I cannot do this for you. Settling a reservation charges the organization, and the agent service reports usage without charging anyone.

What you can do:

1. Open **Settings → Billing**: the summary shows what the period consumed and what is still reserved.
2. Open the **chat panel** to start another run once credits are left.

Open [Billing](/dashboard/billing).`,

  workspace_share_create: `I cannot do this for you. A share link grants read-only access to anyone who holds it, and I cannot hand out authority for the person I act for.

What you can do:

1. Open the workspace from [Workspaces](/workspaces).
2. Press **Share** beside **Rename** on the workspace page.
3. Press **Create link**, then **Copy** to copy the public link.

Open [Workspaces](/workspaces).`,

  workspace_share_revoke: `I cannot do this for you. Revoking a share link changes who can reach the workspace, and I cannot withdraw access on the person's behalf.

What you can do:

1. Open the workspace from [Workspaces](/workspaces).
2. Press **Share** beside **Rename** on the workspace page.
3. Press **Revoke** to end the link; the next visit answers not found.

Open [Workspaces](/workspaces).`,

  doc_connection:
    "Opening a document socket is the browser's handshake with the room owner. The agent reads and writes the document through the capabilities, never by holding a socket of its own.",
  doc_save:
    "Saving now is the editor's own affordance (Ctrl+S). The agent's writes go through doc_append and doc_replace, which the room persists without asking the person to save.",

  export_document: `I cannot export a PDF for you. The file downloads into the browser that asks for it, and I do not control a browser or hand back files.

What you can do:

1. Open the document's surface menu and press **Export as PDF**.
2. Choose where the browser saves the file; it downloads as a PDF named after the workspace.

Open [Document](/workspaces).`,

  export_canvas: `I cannot export an SVG for you. The file downloads into the browser that asks for it, and I do not control a browser or hand back files.

What you can do:

1. Open the canvas's surface menu and press **Export as SVG**.
2. Choose where the browser saves the file; it downloads as an SVG named after the workspace.

Open [Canvas](/workspaces).`,
} as const;
