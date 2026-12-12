"use client";

import { Button } from "@konopskidev/ui/components/button";

import type { ShellUsage } from "../usage";

import { CreditMeter } from "./CreditMeter";
import { UpgradeDialog } from "./UpgradeDialog";

export function UpgradeControl({
  usage,
  variant = "button",
  className,
}: {
  usage: ShellUsage;
  variant?: "meter" | "button";
  className?: string;
}) {
  const upgrade = usage.upgrade;

  if (upgrade === null) {
    return variant === "meter" ? <CreditMeter usage={usage} className={className} /> : null;
  }

  const reason = `You have ${usage.remaining} of ${usage.limit} credits left this period.`;

  return (
    <UpgradeDialog
      planName={usage.planName}
      message={reason}
      upgrade={upgrade}
      trigger={
        variant === "meter" ? (
          <button
            type="button"
            aria-label={`Credits, upgrade to ${upgrade.name}`}
            className={`flex min-w-0 items-center rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring ${className ?? ""}`}
          >
            <CreditMeter usage={usage} />
          </button>
        ) : (
          <Button size="sm" variant="outline" className={className}>
            Upgrade to {upgrade.name}
          </Button>
        )
      }
    />
  );
}
