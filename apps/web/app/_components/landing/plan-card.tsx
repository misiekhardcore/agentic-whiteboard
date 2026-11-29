import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import type { Plan } from "@v2/capabilities";
import { Check } from "lucide-react";
import Link from "next/link";

import { cn } from "./cn";

import { planSignUpPath } from "@/src/billing/plan-choice";
import { signUpPath } from "@/src/routes";
import { formatCreditsPerMonth, formatPrice } from "@/src/ui/billing/formatPlan";

/**
 * One plan: its price, the credits it includes, its seats and its features.
 * Every number and every feature comes from the billing catalog, so a price
 * change never touches this card. Choosing a paid plan carries its id through
 * sign-up to the Billing section that opens its checkout.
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
  const paid = plan.priceMonthlyCents > 0;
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

      <p className="mt-6 flex items-baseline gap-1.5 border-t pt-6">
        <span className="font-display text-h2 font-semibold text-foreground">
          {formatPrice(plan)}
        </span>
      </p>

      <dl className="mt-4 flex flex-col gap-1 text-sm">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Credits</dt>
          <dd className="text-right font-medium">{formatCreditsPerMonth(plan.creditsPerMonth)}</dd>
        </div>
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-muted-foreground">Seats</dt>
          <dd className="text-right font-medium">
            {plan.perSeat
              ? "Billed per seat"
              : `${plan.seatsIncluded} ${plan.seatsIncluded === 1 ? "seat" : "seats"} included`}
          </dd>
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
