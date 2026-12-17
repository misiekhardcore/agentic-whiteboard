import { Button } from "@konopskidev/ui/components/button";
import Link from "next/link";

import { routes } from "@/src/routes";

export default function SettingsNotFound() {
  return (
    <div className="flex flex-col items-start gap-4">
      <h1 className="font-display text-h2 font-semibold">That section is not available</h1>
      <p className="text-muted-foreground">
        It does not exist for this organization, or your role cannot open it.
      </p>
      <Button asChild variant="outline">
        <Link href={routes.dashboardSettings}>Back to settings</Link>
      </Button>
    </div>
  );
}
