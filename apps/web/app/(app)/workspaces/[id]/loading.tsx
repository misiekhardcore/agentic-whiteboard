import { Skeleton } from "@konopskidev/ui/components/skeleton";

/**
 * The workspace route's loading state: the same frame the page renders — the
 * back link, the title line and the document card — so the shell does not jump
 * when the read lands. The shell's header is already on screen.
 */
export default function WorkspaceLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-6 px-4 py-8 sm:px-6 lg:py-12"
    >
      <span className="sr-only">Loading workspace</span>

      <div className="flex flex-col gap-3 border-b border-border pb-6">
        <Skeleton className="h-3 w-28" />
        <Skeleton className="h-9 w-64 max-w-full" />
      </div>

      <div className="card overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/40 px-3 py-2">
          <Skeleton className="h-8 w-56" />
          <Skeleton className="h-8 w-32" />
        </div>
        <Skeleton className="h-80 w-full rounded-none" />
      </div>
    </div>
  );
}
