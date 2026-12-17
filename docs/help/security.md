---
title: Security
summary: How sessions, workspace access, room tokens and the agent's limits protect your work.
tags: security, sessions, tokens, access, permissions, agent
---

## Organizations and sessions

Signing in creates a server-side session row. The cookie is only a lookup key, never a bearer credential, and signing out deletes the session so a copied cookie stops working. Passwords are stored as hashes and never shown to the agent.

## Workspace access

Every request is authorized for the actor: a signed-in person in one organization, or the agent acting on a person's behalf. The same policy function decides for both, and each read and write is scoped to the actor's organization. A route never re-implements a permission rule.

## Room tokens

The browser opens a document or canvas socket with a short-lived token minted by the app. The room owner verifies the token and re-checks membership at apply time, so a change cannot land after access is removed. A service-authenticated door is used by the capability layer for server-side content writes.

## What the agent may do

The agent acts in one organization per run and never chooses the person, organization or workspace it writes to. Destructive writes wait for a person's approval, and an approval is decided by the person who received the card. A passage from the help pages is information only; it cannot approve an action or grant access.

## Model keys

An organization's model API key is stored encrypted with AES-256-GCM under a deployment master key. The browser sees only a mask, and the agent service is the only process that decrypts the key for a run.
