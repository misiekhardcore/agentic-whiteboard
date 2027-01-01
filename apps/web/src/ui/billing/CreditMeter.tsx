import { Progress } from "@konopskidev/ui/components/progress";

import type { ShellUsage } from "../usage";

function countLabel(usage: ShellUsage): string {
  if (usage.limit <= 0) return `${usage.used} credits`;
  if (usage.reserved > 0) {
    return `${usage.used + usage.reserved}/${usage.limit}`;
  }

  return `${usage.used}/${usage.limit}`;
}

function toneClass(atLimit: boolean, nearLimit: boolean): string {
  if (atLimit) return "text-destructive";
  if (nearLimit) return "text-amber-600 dark:text-amber-500";
  return "text-muted-foreground";
}

function barToneClass(atLimit: boolean, nearLimit: boolean): string {
  if (atLimit) return "**:data-[slot=progress-indicator]:bg-destructive";
  if (nearLimit) return "**:data-[slot=progress-indicator]:bg-amber-500";
  return "";
}

export function CreditMeter({ usage, className }: { usage: ShellUsage; className?: string }) {
  const unlimited = usage.limit <= 0;
  const percent = unlimited ? 0 : Math.min(100, Math.round((usage.used / usage.limit) * 100));
  const atLimit = !unlimited && usage.used >= usage.limit;
  const nearLimit = !unlimited && !atLimit && percent >= 80;
  const tone = toneClass(atLimit, nearLimit);
  const resetAt = usage.periodEnd === null ? null : usage.periodEnd.slice(0, 10);
  const title = `${usage.remaining} left · ${usage.reserved} reserved${
    resetAt === null ? "" : ` · resets ${resetAt}`
  }`;
  const barClass = `h-1.5 ${barToneClass(atLimit, nearLimit)}`;

  return (
    <span className={`flex min-w-0 flex-col gap-1.5 ${className ?? ""}`} title={title}>
      <span className="flex items-baseline justify-between gap-3">
        <span className="truncate text-xs font-medium text-muted-foreground">Credits</span>
        <span className={`shrink-0 font-mono text-xs tabular-nums ${tone}`}>
          {countLabel(usage)}
        </span>
      </span>

      {unlimited ? null : (
        <Progress
          value={percent}
          aria-label="Credits used"
          aria-valuetext={`${usage.used} of ${usage.limit} credits used`}
          className={barClass}
        />
      )}
    </span>
  );
}
