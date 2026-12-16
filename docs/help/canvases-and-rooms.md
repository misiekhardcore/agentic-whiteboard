---
title: Canvases and rooms
summary: Draw shapes, connect arrows and use the agent's canvas verbs without racing other boards.
tags: canvas, drawing, shapes, arrows, agent, presence
---

## Draw on the canvas

A workspace canvas is a tldraw board. Draw notes, text, geometric shapes, lines and arrows, or use the ordinary tldraw tools to move and style them. The canvas room owner keeps the live board and saves snapshots to Postgres.

## Shapes and bindings

An arrow can attach each end to a shape with a binding. When the target shape moves, the bound arrow follows it instead of floating over it. Every shape has a stable id that the canvas tools return and accept.

## Read before changing

The agent reads the canvas first and uses only shape ids that a tool returned. A canvas read reports the revision, a summary, the shapes in z-order and whether the page was truncated. A write verb names one operation: create, update, delete, label, move, place, align, stack or distribute.

## Presence and apply

Presence counts the open boards connected to the canvas room. One open board applies an action and acknowledges the revision; a missing acknowledgement is reported rather than assumed. A concurrent browser and the agent both apply through the same room, so neither side silently overwrites the other.

## When the canvas is unavailable

If the canvas service cannot be reached, the agent says the canvas is unavailable instead of describing shapes it did not read. Retry when the service is healthy again.
