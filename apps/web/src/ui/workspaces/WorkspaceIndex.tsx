"use client";

import { closestCorners, DndContext, DragOverlay, MeasuringStrategy } from "@dnd-kit/core";
import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import { WORKSPACE_STATUSES } from "@v2/contracts";

import { BoardColumn } from "./BoardColumn";
import { WORKSPACE_STATUS_LABELS } from "./statusLabels";
import { useWorkspaceBoard } from "./useWorkspaceBoard";
import { WorkspaceCard } from "./WorkspaceCard";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

export function WorkspaceIndex({ workspaces }: { workspaces: WorkspaceCardWorkspace[] }) {
  const board = useWorkspaceBoard(workspaces);

  return (
    <DndContext
      id="workspace-board-dnd"
      sensors={board.sensors}
      collisionDetection={closestCorners}
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      accessibility={{ announcements: board.announcements }}
      onDragStart={board.handleDragStart}
      onDragOver={board.handleDragOver}
      onDragEnd={board.handleDragEnd}
      onDragCancel={board.handleDragCancel}
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3" role="search">
          <label htmlFor="workspace-search" className="sr-only">
            Search workspaces by name or description
          </label>
          <Input
            id="workspace-search"
            type="search"
            value={board.query}
            onChange={(event) => board.setQuery(event.target.value)}
            placeholder="Search by name or description"
            autoComplete="off"
            className="max-w-sm"
          />
          <p aria-live="polite" className="text-sm text-muted-foreground">
            {board.summary}
          </p>
        </div>

        {board.error !== null && (
          <div role="status" className="card flex flex-col items-start gap-2 p-4 text-sm">
            <p className="font-medium text-foreground">The card did not move.</p>
            <p className="text-muted-foreground">{board.error}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => board.setError(null)}>
              Dismiss
            </Button>
          </div>
        )}

        {board.visible.length === 0 ? (
          <div
            role="status"
            className="card flex flex-col items-start gap-2 p-6 text-sm text-muted-foreground"
          >
            <p className="font-medium text-foreground">
              No workspaces match “{board.query.trim()}”.
            </p>
            <p>Clear the search to see all {Object.values(board.columns).flat().length} again.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => board.setQuery("")}>
              Clear search
            </Button>
          </div>
        ) : (
          <div
            className="overflow-x-auto pb-2"
            data-testid="workspace-board"
            data-busy={board.pending > 0}
          >
            <div className="grid grid-cols-[repeat(4,minmax(15rem,1fr))] gap-4">
              {WORKSPACE_STATUSES.map((status) => (
                <BoardColumn
                  key={status}
                  status={status}
                  label={WORKSPACE_STATUS_LABELS[status]}
                  workspaces={board.filtered(status)}
                  onError={board.setError}
                />
              ))}
            </div>
          </div>
        )}
      </div>

      <DragOverlay dropAnimation={null}>
        {board.activeCard === undefined ? null : (
          <div className="w-72 opacity-95 shadow-lg">
            <WorkspaceCard workspace={board.activeCard} showStage={false} as="div" />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
