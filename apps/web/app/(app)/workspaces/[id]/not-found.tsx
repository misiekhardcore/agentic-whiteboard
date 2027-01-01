import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";

import { routes } from "@/src/routes";

export default function WorkspaceNotFound() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-start gap-4 px-4 py-16">
      <h1 className="font-display text-h2 font-semibold">That workspace could not be found</h1>
      <p className="text-muted-foreground">
        It may have been deleted, or it belongs to an organization you are not acting in.
      </p>
      <Button asChild variant="outline">
        <Link href={routes.workspaces}>Back to all workspaces</Link>
      </Button>
    </div>
  );
}
