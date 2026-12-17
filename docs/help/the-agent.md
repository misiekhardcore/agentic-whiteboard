---
title: The agent
summary: Start a turn, understand tools and approvals, stop or retry a turn, read replies aloud and manage chat threads.
tags: agent, chat, tools, approval, threads, stop, read aloud, voice
---

## Start a turn

Open a chat panel on the dashboard, the board or inside a workspace. Type your request and press Enter. The agent acts on your behalf in the active organization and can only use the workspace context that the chat carries.

Each turn is stored in the chat's transcript. Reloading the page or opening the chat in another browser shows the same messages from the checkpoint.

## Tools and approvals

The agent can call any capability in the product, including read capabilities and ordinary writes. A destructive capability such as archiving or deleting a workspace parks as an approval card. Approve it to run the change as yourself, reject it, or send a note to revise the request. Reads never need approval.

Some capabilities answer the agent instead of acting. Billing, organization ownership and membership changes return a fixed explanation and a link to the page where you can do them. A fixed explanation is the answer for that question and stays as written.

## Read replies aloud

The speaker in the chat composer turns reading on or off for every chat. When it is on, the browser reads each answer as it arrives. Press the speaker on a reply to read that reply again or to stop it.

Open **Settings → Preferences** to choose the **Read agent replies aloud** switch and the **Voice**. Voices come from your browser and operating system, so the list differs between devices. When a saved voice is not available on a device, that device uses its default voice.

Reading aloud uses your browser's speech. A browser without speech leaves the text on the page.

## Stop and retry

Press **Stop** while a turn runs to cancel the model call and end the turn. If a turn fails because of a rate limit or a transient service error, the newest failed reply offers **Retry**. Retrying reuses the failed run so the outage is not charged twice.

## Chat threads

The chat actions in the header let you start a new chat, rename it, archive it or delete it. Archived chats stay readable for thirty days, then they are removed with their transcript. A branch creates a new chat with a copy of another chat's turns through a chosen message.

## A From line

When the agent answers a product question from the help pages, it ends the answer with a `From:` line that names the pages it used.
