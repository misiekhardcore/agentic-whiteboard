---
title: When something fails
summary: Read the failure copy the agent panel shows and know what to try next.
tags: failures, errors, rate limit, model, unavailable, retry
---

## The model is not configured

If the deployment has no agent model or an organization's stored key cannot be read, the chat panel says the agent is not configured. The run fails with a clear reason and nothing is charged. Ask an organization owner or admin to save a valid key in the organization's secrets.

## Rate limits and long conversations

When the provider answers with a rate limit, the run waits for the window the provider names, up to three waits of at most a minute each, then ends as rate limited. When the provider says the request is larger than its context window, the run ends as conversation to too long with no retry. Start a new chat or send a shorter request in that case.

## A turn that stopped or failed

Press **Retry** on the newest failed reply to run the turn again without opening a second charge. If a run was stopped, send the request again when you are ready. A stopped run is not retried automatically.

## The canvas or document is unavailable

A capability that cannot reach a room owner returns an unavailable refusal. The agent tells you what it could not read instead of guessing. Wait a moment and ask again, or reload the workspace to reconnect the editor.

## A membership changed during a run

If you lose access to the workspace while a run is working, the run aborts before its next step. Nothing is written after the membership disappears. Ask an owner or admin to restore access if you still need the work.
