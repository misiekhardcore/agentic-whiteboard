import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Badge } from "@konopskidev/ui/components/badge";
import type { UpgradePath } from "@v2/capabilities";

import { UpgradeForm } from "@/app/(app)/dashboard/(settings)/billing/_components/plan-actions";

export function UpgradeOffer({ planName, upgrade }: { planName: string; upgrade: UpgradePath }) {
  return (
    <div className="flex flex-col gap-2">
      <div
        className="flex items-center justify-between gap-3 rounded-md border border-primary/40 p-3 ring-1 ring-primary/15"
        aria-current="true"
      >
        <span className="text-sm font-medium">{planName}</span>
        <Badge variant="secondary">Current plan</Badge>
      </div>

      <div className="flex items-center justify-between gap-3 rounded-md border p-3">
        <div>
          <p className="text-sm font-medium">{upgrade.name}</p>
          <p className="text-xs text-muted-foreground">More credits each month</p>
        </div>
        <UpgradeForm
          planId={upgrade.planId}
          planName={upgrade.name}
          label={`Upgrade to ${upgrade.name}`}
        />
      </div>

      <Alert>
        <AlertDescription>
          Upgrading raises the limit now and keeps the credits already used this period.
        </AlertDescription>
      </Alert>
    </div>
  );
}
