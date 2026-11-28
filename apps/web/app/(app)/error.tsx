"use client";

import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";
import { useEffect } from "react";

import { routes } from "@/src/routes";

/**
 * The signed-in error boundary. It sits inside the `(app)` layout, so the shell
 * stays mounted: retrying re-renders the failed page and the session, the header
 * and the account are already resolved around it.
 */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error("[app] rendering failed:", error);
  }, [error]);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4 py-16">
      <h1 className="font-display text-h2 font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">
        This page could not be rendered. You are still signed in; trying again re-reads it.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={() => retry()}>
          Try again
        </Button>
        <Button asChild variant="outline">
          <Link href={routes.workspaces}>Back to all workspaces</Link>
        </Button>
      </div>
    </div>
  );
}
