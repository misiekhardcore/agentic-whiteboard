---
title: Documents and rooms
summary: Edit a workspace document together, save its revision and let the agent read or change blocks.
tags: document, editor, room, collaboration, save, revision
---

## Open the document

Open a workspace to see its document beside the canvas. The document is a block editor: headings, paragraphs and lists are top-level blocks with stable ids. Those ids stay the same when you edit above or below them.

## Edit together

Everyone in a workspace can edit the document at the same time. Changes merge through the document room owner, so two people typing in different blocks do not overwrite each other. Presence shows who else has the workspace open.

## Save and revision

The editor saves when you press **Ctrl+S**. The document room owner persists the current state and returns its revision. The revision advances once per quiet period and immediately on a save, and the stored copy is always that room's state.

## Read and write with the agent

The agent reads the document through the read capability and writes through append and replace capabilities. A replace names a block id, never an offset, so a concurrent edit above the block does not move the target. Each agent write carries an operation key, so a retry applies nothing twice.

## What the agent cannot do

The agent does not hold an editor socket and does not save on your behalf. Its writes go through capabilities, and the document room persists them without asking you to press save.
