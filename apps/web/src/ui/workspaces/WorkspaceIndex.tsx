"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Input } from "@konopskidev/ui/components/input";
import { useState } from "react";

import { matchesWorkspace } from "./matchesWorkspace";
import { WorkspaceCard } from "./WorkspaceCard";
import type { WorkspaceCardWorkspace } from "./WorkspaceCard";

/**
 * The index's list and its search field. Filtering happens in the browser over
 * the rows the page already read, so typing never costs a request and the URL
 * keeps naming the account rather than a transient query.
 */
export function WorkspaceIndex({ workspaces }: { workspaces: WorkspaceCardWorkspace[] }) {
  const [query, setQuery] = useState("");
  const visible = workspaces.filter((workspace) => matchesWorkspace(query, workspace));
  const searching = query.trim() !== "";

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
          {searching
            ? `${visible.length} of ${workspaces.length} match “${query.trim()}”`
            : `${workspaces.length} ${workspaces.length === 1 ? "workspace" : "workspaces"}`}
        </p>
      </div>

      {visible.length === 0 ? (
        <div
          role="status"
          className="card flex flex-col items-start gap-2 p-6 text-sm text-muted-foreground"
        >
          <p className="font-medium text-foreground">No workspaces match “{query.trim()}”.</p>
          {/* The way out is stated rather than guessed at. */}
          <p>Clear the search to see all {workspaces.length} again.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setQuery("")}>
            Clear search
          </Button>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {visible.map((workspace) => (
            <WorkspaceCard key={workspace.id} workspace={workspace} />
          ))}
        </ul>
      )}
    </div>
  );
}
