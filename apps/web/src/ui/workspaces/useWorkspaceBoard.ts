"use client";

import { KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import type {
  Announcements,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  UniqueIdentifier,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { toast } from "@konopskidev/ui/components/sonner";
import { CHANGE_KEYS, isWorkspaceStatus } from "@v2/contracts";
import type { WorkspaceStatus } from "@v2/contracts";
import { useEffect, useRef, useState } from "react";

import { columnOf, columnsOf, insertCard, reorderColumn, settleMove } from "./boardOrder";
import type { WorkspaceColumns } from "./boardOrder";
import { matchesWorkspace } from "./matchesWorkspace";
import { WORKSPACE_STATUS_LABELS } from "./statusLabels";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

import { moveWorkspaceAction } from "@/app/(app)/workspaces/actions";
import { useChangesDispatch } from "@/src/ui/changes/ChangesProvider";

export function useWorkspaceBoard(workspaces: readonly WorkspaceCardWorkspace[]) {
  const [query, setQuery] = useState("");
  const [columns, setColumns] = useState<WorkspaceColumns>(() => columnsOf(workspaces));
  const [knownWorkspaces, setKnownWorkspaces] = useState(workspaces);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const [pending, setPending] = useState(0);
  const announce = useChangesDispatch();
  const columnsRef = useRef(columns);
  const snapshotRef = useRef(columns);
  const moveQueue = useRef<Promise<void>>(Promise.resolve());
  const [confirmed, setConfirmed] = useState<ReadonlyMap<string, WorkspaceStatus>>(new Map());

  useEffect(() => {
    columnsRef.current = columns;
  }, [columns]);

  if (knownWorkspaces !== workspaces) {
    setKnownWorkspaces(workspaces);

    if (pending === 0) {
      let next = columnsOf(workspaces);
      const settled = new Map(confirmed);

      for (const [id, status] of settled) {
        const source = columnOf(next, id);
        const card =
          source === null ? undefined : next[source].find((workspace) => workspace.id === id);

        if (card === undefined || source === status) {
          settled.delete(id);
          continue;
        }

        next = insertCard(next, card, status, next[status].length);
      }

      setColumns(next);
      if (settled.size !== confirmed.size) setConfirmed(settled);
    }
  }

  function updateColumns(next: WorkspaceColumns): void {
    columnsRef.current = next;
    setColumns(next);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const all = Object.values(columns).flat();
  const visible = all.filter((workspace) => matchesWorkspace(query, workspace));
  const searching = query.trim() !== "";
  const summary = searching
    ? `${visible.length} of ${all.length} match “${query.trim()}”`
    : `${visible.length} ${visible.length === 1 ? "workspace" : "workspaces"}`;

  function filtered(status: WorkspaceStatus): WorkspaceCardWorkspace[] {
    return columns[status].filter((workspace) => matchesWorkspace(query, workspace));
  }

  function nameOf(id: UniqueIdentifier): string {
    const status = columnOf(columnsRef.current, id);
    if (status === null) return "the card";
    if (isWorkspaceStatus(String(id))) return `${WORKSPACE_STATUS_LABELS[status]} column`;

    return (
      columnsRef.current[status].find((workspace) => workspace.id === String(id))?.name ??
      "the card"
    );
  }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${nameOf(active.id)}.`,
    onDragOver: ({ active, over }) =>
      over === null
        ? `${nameOf(active.id)} is over no column.`
        : `${nameOf(active.id)} is over ${nameOf(over.id)}.`,
    onDragEnd: ({ active, over }) =>
      over === null
        ? `${nameOf(active.id)} was dropped.`
        : `${nameOf(active.id)} was dropped on ${nameOf(over.id)}.`,
    onDragCancel: ({ active }) => `${nameOf(active.id)} was returned to its place.`,
  };

  function queueMove(
    move: {
      workspaceId: string;
      status: WorkspaceStatus;
      previousId: string | null;
      nextId: string | null;
    },
    snapshot: WorkspaceColumns,
  ): void {
    setPending((count) => count + 1);
    moveQueue.current = moveQueue.current.then(async () => {
      const result = await moveWorkspaceAction(move);

      if (!result.ok) {
        updateColumns(snapshot);
        const name =
          Object.values(snapshot)
            .flat()
            .find((workspace) => workspace.id === move.workspaceId)?.name ?? "the card";
        toast.error(`Could not move “${name}”: ${result.error}`, {
          id: `workspace-move:${move.workspaceId}`,
          duration: Infinity,
        });
      } else {
        setConfirmed((map) => new Map(map).set(move.workspaceId, move.status));
        announce([CHANGE_KEYS.workspaces, CHANGE_KEYS.workspace(move.workspaceId)]);
      }

      setPending((count) => count - 1);
    });
  }

  function handleDragStart(event: DragStartEvent): void {
    snapshotRef.current = columnsRef.current;
    setActiveId(event.active.id);
  }

  function handleDragOver(event: DragOverEvent): void {
    const { active, over } = event;
    if (over === null) return;

    const activeCardId = String(active.id);
    const overCardId = String(over.id);
    if (activeCardId === overCardId) return;

    const current = columnsRef.current;
    const from = columnOf(current, activeCardId);
    const to = columnOf(current, overCardId);
    if (from === null || to === null || from === to) return;

    const card = current[from].find((workspace) => workspace.id === activeCardId);
    if (card === undefined) return;

    const overIndex = current[to].findIndex((workspace) => workspace.id === overCardId);
    const insertAt = overIndex === -1 ? current[to].length : overIndex;

    updateColumns(insertCard(current, card, to, insertAt));
  }

  function handleDragEnd(event: DragEndEvent): void {
    const { active, over } = event;
    setActiveId(null);

    if (over === null) {
      updateColumns(snapshotRef.current);
      return;
    }

    const activeCardId = String(active.id);
    const overCardId = String(over.id);

    const current = columnsRef.current;
    const to = columnOf(current, overCardId);
    const from = columnOf(current, activeCardId);

    if (to === null || from === null) {
      updateColumns(snapshotRef.current);
      return;
    }

    const card = current[from].find((workspace) => workspace.id === activeCardId);
    if (card === undefined) {
      updateColumns(snapshotRef.current);
      return;
    }

    let next = current;

    if (activeCardId !== overCardId) {
      if (from !== to) {
        const overIndex = isWorkspaceStatus(overCardId)
          ? current[to].length
          : current[to].findIndex((workspace) => workspace.id === overCardId);
        next = insertCard(current, card, to, overIndex === -1 ? current[to].length : overIndex);
      } else if (!isWorkspaceStatus(overCardId)) {
        next = reorderColumn(current, to, activeCardId, overCardId);
      }

      if (next !== current) updateColumns(next);
    }

    const move = settleMove(next, snapshotRef.current, activeCardId);

    if (move === null) {
      if (next !== snapshotRef.current) updateColumns(snapshotRef.current);
      return;
    }

    queueMove(
      {
        workspaceId: activeCardId,
        status: move.status,
        previousId: move.previousId,
        nextId: move.nextId,
      },
      snapshotRef.current,
    );
  }

  function handleDragCancel(): void {
    setActiveId(null);
    updateColumns(snapshotRef.current);
  }

  const activeStatus = activeId === null ? null : columnOf(columns, activeId);
  const activeCard =
    activeId === null || activeStatus === null
      ? undefined
      : columns[activeStatus].find((workspace) => workspace.id === String(activeId));

  return {
    columns,
    query,
    setQuery,
    pending,
    sensors,
    announcements,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
    filtered,
    visible,
    searching,
    summary,
    activeId,
    activeCard,
  };
}
