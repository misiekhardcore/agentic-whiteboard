import { Badge } from "@konopskidev/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import type { BillingPlanCard } from "@v2/capabilities";

import { ManageForm, UpgradeForm } from "./plan-actions";

import {
  describeDifference,
  formatCreditsPerMonth,
  formatPrice,
} from "@/src/ui/billing/formatPlan";

export function PlanCard({
  card,
  canManage,
  liveSubscription,
  requested = false,
}: {
  card: BillingPlanCard;
  canManage: boolean;
  liveSubscription: boolean;
  requested?: boolean;
}) {
  return (
    <Card
      className={
        requested ? "flex flex-col border-primary/40 ring-1 ring-primary/15" : "flex flex-col"
      }
    >
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>{card.plan.name}</CardTitle>
          {!!card.current && <Badge variant="secondary">Current</Badge>}
        </div>
        <CardDescription>{formatPrice(card.plan)}</CardDescription>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        <p className="text-sm font-medium">{formatCreditsPerMonth(card.plan.creditsPerMonth)}</p>
        <ul className="flex list-disc flex-col gap-1 ps-5 text-sm text-muted-foreground">
          {card.plan.features.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
        {card.current ? null : (
          <p className="text-sm text-muted-foreground">{describeDifference(card.difference)}</p>
        )}
      </CardContent>

      {card.current ? null : (
        <CardFooter>
          {!!canManage &&
            (liveSubscription ? (
              <ManageForm label={card.plan.priceMonthlyCents === 0 ? "Manage" : "Change plan"} />
            ) : (
              <UpgradeForm
                planId={card.plan.id}
                planName={card.plan.name}
                label={requested ? `Continue with ${card.plan.name}` : "Upgrade"}
              />
            ))}
        </CardFooter>
      )}
    </Card>
  );
}
