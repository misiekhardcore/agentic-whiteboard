"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@konopskidev/ui/components/dropdown-menu";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { FileDown, MoreHorizontal } from "lucide-react";
import Link from "next/link";

import type { ExportSurface } from "./export-download";

import { routes } from "@/src/routes";

export type ExportViewState =
  | { kind: "idle" }
  | { kind: "exporting" }
  | { kind: "refused"; message: string }
  | { kind: "failed"; message: string };

export function SurfaceExportControl({
  surface,
  state,
  onExport,
  onCancel,
  onRetry,
}: {
  surface: ExportSurface;
  state: ExportViewState;
  onExport: () => void;
  onCancel: () => void;
  onRetry: () => void;
}) {
  const label = surface === "document" ? "Document" : "Canvas";

  if (state.kind === "exporting") {
    return (
      <div
        data-testid="surface-export"
        data-surface={surface}
        role="status"
        className="flex items-center gap-2 text-sm text-muted-foreground"
      >
        <Spinner aria-hidden />
        <span>Rendering PDF…</span>
        <Button type="button" variant="outline" size="xs" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    );
  }

  if (state.kind === "refused") {
    return (
      <div data-testid="surface-export" data-surface={surface} role="alert">
        <Alert className="w-auto py-2">
          <AlertDescription className="flex flex-wrap items-center gap-2">
            <span>{state.message}</span>
            <Button asChild variant="outline" size="xs">
              <Link href={routes.dashboardBilling}>Open Billing</Link>
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (state.kind === "failed") {
    return (
      <div
        data-testid="surface-export"
        data-surface={surface}
        role="alert"
        className="flex flex-wrap items-center gap-2 text-sm text-destructive"
      >
        <span>{state.message}</span>
        <Button type="button" variant="ghost" size="xs" onClick={onRetry}>
          Try again
        </Button>
      </div>
    );
  }

  return (
    <div data-testid="surface-export" data-surface={surface}>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`${label} menu`}>
            <MoreHorizontal aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onExport}>
            <FileDown aria-hidden />
            Export as PDF
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
