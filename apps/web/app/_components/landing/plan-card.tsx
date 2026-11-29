import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import {
  formatPlanPeriod,
  formatPlanPrice,
  isPaidPlan,
  planCredits,
  type Plan,
  planWorkspaces,
} from "@v2/contracts";
import { Check } from "lucide-react";
import Link from "next/link";

import { cn } from "./cn";

import { planSignUpPath } from "@/src/billing/plan-choice";
import { signUpPath } from "@/src/routes";

/**
 * One plan: its price, the credits it includes and what it allows. Every
 * number and every sentence comes from the catalog module, so a price change
 * never touches this card. The landing grid and the future billing page render
 * the same card, so the two surfaces cannot drift.
 */
export function PlanCard({
  plan,
  featured = false,
  className,
}: {
  plan: Plan;
  featured?: boolean;
  className?: string;
}) {
  const paid = isPaidPlan(plan);
  const cta = paid
    ? { label: `Choose ${plan.name}`, href: planSignUpPath(plan) }
    : { label: "Start for free", href: signUpPath() };

  return (
    <article
      className={cn(
        "card relative flex flex-col p-6 shadow-xs",
        featured && "border-primary/40 ring-1 ring-primary/15",
        className,
      )}
    >
      {featured && (
        <Badge className="absolute -top-3 left-6" variant="default">
          Most popular
        </Badge>
      )}

      <h3 className="font-display text-h3 font-semibold">{plan.name}</h3>
      <p className="mt-1.5 font-serif text-sm text-pretty text-muted-foreground">{plan.summary}</p>

      <p className="mt-6 flex items-baseline gap-1.5 border-t pt-6">
        <span className="font-display text-h2 font-semibold text-foreground">
          {formatPlanPrice(plan)}
        </span>
        <span className="text-xs font-medium text-muted-foreground">{formatPlanPeriod(plan)}</span>
      </p>

      <dl className="mt-4 flex flex-col gap-1 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Credits</dt>
          <dd className="text-right font-medium">{planCredits(plan)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Workspaces</dt>
          <dd className="text-right font-medium">{planWorkspaces(plan)}</dd>
        </div>
      </dl>

      <ul className="mt-6 flex flex-1 flex-col gap-3">
        {plan.features.map((feature) => (
          <li key={feature} className="flex items-start gap-2.5 text-sm leading-relaxed">
            <span className="mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border border-primary/30 bg-primary/5 text-primary">
              <Check className="size-2.5" aria-hidden="true" />
            </span>
            <span className="text-foreground/90">{feature}</span>
          </li>
        ))}
      </ul>

      <div className="mt-8">
        <Button asChild variant={featured ? "primary" : "outline"} className="w-full">
          <Link href={cta.href}>{cta.label}</Link>
        </Button>
      </div>
    </article>
  );
}
