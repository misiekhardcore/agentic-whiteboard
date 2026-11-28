import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";

import { routes } from "@/src/routes";

/**
 * A settings section the actor may not open answers as missing rather than
 * explaining which rule refused it — the navigation already hides it, and the
 * capability is what refused the direct request.
 */
export default function SettingsNotFound() {
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="font-display text-h2 font-semibold">That section is not available</h1>
      <p className="text-muted-foreground">
        It does not exist for this account, or your role cannot open it.
      </p>
      <Button asChild variant="outline">
        <Link href={routes.dashboardSettings}>Back to settings</Link>
      </Button>
    </div>
  );
}
