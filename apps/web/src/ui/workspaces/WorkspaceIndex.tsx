"use client";

import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import { useState } from "react";

import { groupWorkspacesByStatus } from "./groupWorkspacesByStatus";
import { matchesWorkspace } from "./matchesWorkspace";
import { WorkspaceCard } from "./WorkspaceCard";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

export function WorkspaceIndex({ workspaces }: { workspaces: WorkspaceCardWorkspace[] }) {
  const [query, setQuery] = useState("");
  const visible = workspaces.filter((workspace) => matchesWorkspace(query, workspace));
  const searching = query.trim() !== "";
  const columns = groupWorkspacesByStatus(visible);
  const summary = searching
    ? `${visible.length} of ${workspaces.length} match “${query.trim()}”`
    : `${workspaces.length} ${workspaces.length === 1 ? "workspace" : "workspaces"}`;

  return (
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

      {visible.length === 0 ? (
        <div
          role="status"
          className="card flex flex-col items-start gap-2 p-6 text-sm text-muted-foreground"
        >
          <p className="font-medium text-foreground">No workspaces match “{query.trim()}”.</p>
          <p>Clear the search to see all {workspaces.length} again.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setQuery("")}>
            Clear search
          </Button>
        </div>
      ) : (
        <div className="overflow-x-auto pb-2" data-testid="workspace-board">
          <div className="grid grid-cols-[repeat(4,minmax(15rem,1fr))] gap-4">
            {columns.map((column) => (
              <section
                key={column.status}
                aria-label={column.label}
                className="flex min-w-0 flex-col gap-3"
              >
                <h2 className="flex items-center gap-2 text-sm font-medium">
                  {column.label}
                  <Badge variant="secondary">{column.workspaces.length}</Badge>
                </h2>

                {column.workspaces.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No workspaces in {column.label.toLowerCase()} yet.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {column.workspaces.map((workspace) => (
                      <WorkspaceCard key={workspace.id} workspace={workspace} />
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
