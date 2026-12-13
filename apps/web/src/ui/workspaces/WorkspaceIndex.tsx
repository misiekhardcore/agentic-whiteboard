"use client";

import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type {
  Announcements,
  DragEndEvent,
  DragOverEvent,
  DragStartEvent,
  UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import type { WorkspaceStatus } from "@v2/contracts";
import { WORKSPACE_STATUSES } from "@v2/contracts";
import { useEffect, useRef, useState } from "react";

import { groupWorkspacesByStatus } from "./groupWorkspacesByStatus";
import { matchesWorkspace } from "./matchesWorkspace";
import { WORKSPACE_STATUS_LABELS } from "./statusLabels";
import { WorkspaceCardSurface } from "./WorkspaceCard";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";
import { WorkspaceCardMenu } from "./WorkspaceCardMenu";

import { moveWorkspaceAction } from "@/app/(app)/workspaces/actions";

export type WorkspaceColumns = Record<WorkspaceStatus, WorkspaceCardWorkspace[]>;

export function columnsOf(workspaces: readonly WorkspaceCardWorkspace[]): WorkspaceColumns {
  const columns = groupWorkspacesByStatus(workspaces);

  return Object.fromEntries(
    columns.map((column) => [
      column.status,
      [...column.workspaces].sort(
        (left, right) => left.position - right.position || left.name.localeCompare(right.name),
      ),
    ]),
  ) as WorkspaceColumns;
}

function isStatus(value: unknown): value is WorkspaceStatus {
  return typeof value === "string" && (WORKSPACE_STATUSES as readonly string[]).includes(value);
}

function columnOf(columns: WorkspaceColumns, id: UniqueIdentifier): WorkspaceStatus | null {
  const needle = String(id);
  if (isStatus(needle)) return needle;

  return (
    WORKSPACE_STATUSES.find((status) =>
      columns[status].some((workspace) => workspace.id === needle),
    ) ?? null
  );
}

function SortableWorkspaceCard({
  workspace,
  onError,
}: {
  workspace: WorkspaceCardWorkspace;
  onError: (message: string) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: workspace.id,
  });

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={isDragging ? "touch-none opacity-40" : "touch-none"}
      {...attributes}
      {...listeners}
    >
      <WorkspaceCardSurface
        workspace={workspace}
        menu={<WorkspaceCardMenu workspace={workspace} onError={onError} />}
      />
    </li>
  );
}

function BoardColumn({
  status,
  label,
  workspaces,
  onError,
}: {
  status: WorkspaceStatus;
  label: string;
  workspaces: WorkspaceCardWorkspace[];
  onError: (message: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });

  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={`flex min-w-0 flex-col gap-3 rounded-lg p-1 transition-colors ${
        isOver ? "bg-accent/40" : ""
      }`}
    >
      <h2 className="flex items-center gap-2 text-sm font-medium">
        {label}
        <Badge variant="secondary">{workspaces.length}</Badge>
      </h2>

      <SortableContext
        items={workspaces.map((workspace) => workspace.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul className="flex min-h-24 flex-col gap-3">
          {workspaces.map((workspace) => (
            <SortableWorkspaceCard key={workspace.id} workspace={workspace} onError={onError} />
          ))}
          {workspaces.length === 0 && (
            <li className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
              No workspaces in {label.toLowerCase()} yet.
            </li>
          )}
        </ul>
      </SortableContext>
    </section>
  );
}

export function WorkspaceIndex({ workspaces }: { workspaces: WorkspaceCardWorkspace[] }) {
  const [query, setQuery] = useState("");
  const [columns, setColumns] = useState<WorkspaceColumns>(() => columnsOf(workspaces));
  const [knownWorkspaces, setKnownWorkspaces] = useState(workspaces);
  const [activeId, setActiveId] = useState<UniqueIdentifier | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const columnsRef = useRef(columns);
  const snapshotRef = useRef(columns);
  const moveQueue = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    columnsRef.current = columns;
  }, [columns]);

  function updateColumns(next: WorkspaceColumns): void {
    columnsRef.current = next;
    setColumns(next);
  }

  if (knownWorkspaces !== workspaces) {
    setKnownWorkspaces(workspaces);
    setColumns(columnsOf(workspaces));
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const visible = Object.values(columns)
    .flat()
    .filter((workspace) => matchesWorkspace(query, workspace));
  const searching = query.trim() !== "";
  const summary = searching
    ? `${visible.length} of ${Object.values(columns).flat().length} match “${query.trim()}”`
    : `${visible.length} ${visible.length === 1 ? "workspace" : "workspaces"}`;

  function filtered(status: WorkspaceStatus): WorkspaceCardWorkspace[] {
    return columns[status].filter((workspace) => matchesWorkspace(query, workspace));
  }

  function nameOf(id: UniqueIdentifier): string {
    const status = columnOf(columnsRef.current, id);
    if (status === null) return "the card";
    if (isStatus(String(id))) return `${WORKSPACE_STATUS_LABELS[status]} column`;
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

  function handleDragStart(event: DragStartEvent): void {
    snapshotRef.current = columnsRef.current;
    setActiveId(event.active.id);
    setError(null);
  }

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
        setError(result.error);
      }

      setPending((count) => count - 1);
    });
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

    const overItems = current[to];
    const overIndex = overItems.findIndex((workspace) => workspace.id === overCardId);
    const insertAt = overIndex === -1 ? overItems.length : overIndex;
    const moved: WorkspaceCardWorkspace = {
      ...card,
      status: to,
      statusLabel: WORKSPACE_STATUS_LABELS[to],
    };

    updateColumns({
      ...current,
      [from]: current[from].filter((workspace) => workspace.id !== activeCardId),
      [to]: [...overItems.slice(0, insertAt), moved, ...overItems.slice(insertAt)],
    });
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
    if (activeCardId === overCardId) return;

    const current = columnsRef.current;
    const to = columnOf(current, overCardId);
    const from = columnOf(current, activeCardId);

    if (to === null || from === null) {
      updateColumns(snapshotRef.current);
      return;
    }

    let next = current;

    if (from === to && !isStatus(overCardId)) {
      const items = current[to];
      const oldIndex = items.findIndex((workspace) => workspace.id === activeCardId);
      const newIndex = items.findIndex((workspace) => workspace.id === overCardId);
      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        next = { ...current, [to]: arrayMove(items, oldIndex, newIndex) };
        updateColumns(next);
      }
    }

    const column = next[to];
    const index = column.findIndex((workspace) => workspace.id === activeCardId);
    const previousId = index > 0 ? column[index - 1]?.id : null;
    const nextId = index === -1 ? null : (column[index + 1]?.id ?? null);

    queueMove(
      {
        workspaceId: activeCardId,
        status: to,
        previousId: previousId ?? null,
        nextId: nextId ?? null,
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

  return (
    <DndContext
      id="workspace-board-dnd"
      sensors={sensors}
      collisionDetection={closestCorners}
      accessibility={{ announcements }}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3" role="search">
          <label htmlFor="workspace-search" className="sr-only">
            Search workspaces by name or description
          </label>
          <Input
            id="workspace-search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name or description"
            autoComplete="off"
            className="max-w-sm"
          />
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {summary}
          </p>
        </div>

        {error !== null && (
          <div role="status" className="card flex flex-col items-start gap-2 p-4 text-sm">
            <p className="font-medium text-foreground">The card did not move.</p>
            <p className="text-muted-foreground">{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setError(null)}>
              Dismiss
            </Button>
          </div>
        )}

        {visible.length === 0 ? (
          <div
            role="status"
            className="card flex flex-col items-start gap-2 p-6 text-sm text-muted-foreground"
          >
            <p className="font-medium text-foreground">No workspaces match “{query.trim()}”.</p>
            <p>Clear the search to see all {Object.values(columns).flat().length} again.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear search
            </Button>
          </div>
        ) : (
          <div
            className="overflow-x-auto pb-2"
            data-testid="workspace-board"
            data-busy={pending > 0}
          >
            <div className="grid grid-cols-[repeat(4,minmax(15rem,1fr))] gap-4">
              {WORKSPACE_STATUSES.map((status) => (
                <BoardColumn
                  key={status}
                  status={status}
                  label={WORKSPACE_STATUS_LABELS[status]}
                  workspaces={filtered(status)}
                  onError={setError}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <DragOverlay dropAnimation={null}>
        {activeCard === undefined ? null : (
          <div className="w-72 opacity-95 shadow-lg">
            <WorkspaceCardSurface workspace={activeCard} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
