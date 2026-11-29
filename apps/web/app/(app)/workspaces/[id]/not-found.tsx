import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";

import { routes } from "@/src/routes";

/** A workspace id that exists for nobody this person may see is a page, not a stack trace. */
export default function WorkspaceNotFound() {
  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-start gap-4 px-4 py-16">
      <h1 className="font-display text-h2 font-semibold">That workspace could not be found</h1>
      <p className="text-muted-foreground">
        It may have been deleted, or it belongs to an account you are not acting in.
      </p>
      <Button asChild variant="outline">
        <Link href={routes.workspaces}>Back to all workspaces</Link>
      </Button>
    </div>
  );
}
