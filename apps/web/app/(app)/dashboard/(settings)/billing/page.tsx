import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Badge } from "@konopskidev/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import { CHANGE_KEYS } from "@v2/contracts";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ManageForm } from "./_components/plan-actions";
import { PlanCard } from "./_components/plan-card";

import { requestedPlan } from "@/src/billing/plan-choice";
import { routes } from "@/src/routes";
import { loadBillingView } from "@/src/server/billing/view";
import { requireActor } from "@/src/server/identity/actor";
import {
  formatCredits,
  formatCreditsPerMonth,
  formatDay,
  formatPrice,
} from "@/src/ui/billing/formatPlan";
import { RefreshOnChanges } from "@/src/ui/changes/ChangesProvider";

export const metadata: Metadata = { title: "Billing" };
export const dynamic = "force-dynamic";

export default async function BillingPage({ searchParams }: PageProps<"/dashboard/billing">) {
  const chosen = requestedPlan((await searchParams).plan);

  const session = await requireActor();
  if (session === null) return null;

  const view = await loadBillingView(session);
  if (view === null) notFound();

  const chosenCard =
    chosen === undefined ? undefined : view.plans.find((card) => card.plan.id === chosen.id);

  const liveSubscription = view.subscription !== null && view.subscription.status !== "canceled";
  const planEnds = view.subscription?.cancelAtPeriodEnd
    ? `Your plan stays active until ${formatDay(view.subscription.currentPeriodEnd)}.`
    : null;

  const allowance =
    view.organization.ownerType === "organization"
      ? `Every seat gets ${formatCreditsPerMonth(view.plan.creditsPerMonth)}. These are your own credits, not a shared pool.`
      : formatCreditsPerMonth(view.plan.creditsPerMonth);

  return (
    <>
      <RefreshOnChanges keys={[CHANGE_KEYS.workspaces]} />
      <header className="stack-tight">
        <h1 className="font-display text-h2 font-semibold">Billing</h1>
        <p className="text-sm text-muted-foreground">
          What {view.organization.name} pays for, and what every plan includes.
        </p>
      </header>

      {view.canManage ? null : (
        <Alert>
          <AlertDescription>
            Only owners and admins can change the plan. You can still see what this organization
            pays for.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>{view.plan.name} plan</CardTitle>
              <CardDescription>{formatPrice(view.plan)}</CardDescription>
            </div>
            {view.subscription === null ? null : (
              <Badge
                variant={view.subscription.status === "past_due" ? "destructive" : "secondary"}
              >
                {view.subscription.status}
              </Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="stack">
          <section className="stack-tight">
            <h2 className="font-display text-h3 font-semibold">The bill</h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Owner</dt>
                <dd className="font-medium">{view.organization.name}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Seats</dt>
                <dd className="font-medium">{view.seats}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Workspaces</dt>
                <dd className="font-medium">
                  {view.workspaces.used} of {view.workspaces.limit ?? "unlimited"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Period ends</dt>
                <dd className="font-medium">{view.periodEnd ? formatDay(view.periodEnd) : "—"}</dd>
              </div>
            </dl>
          </section>

          <section className="stack-tight">
            <h2 className="font-display text-h3 font-semibold">Your credits</h2>
            <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <dt className="text-muted-foreground">Used</dt>
                <dd className="font-medium">{formatCredits(view.credits.used)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Reserved by live runs</dt>
                <dd className="font-medium">{formatCredits(view.credits.reserved)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Included each period</dt>
                <dd className="font-medium">{formatCredits(view.credits.limit)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Resets</dt>
                <dd className="font-medium">{view.periodEnd ? formatDay(view.periodEnd) : "—"}</dd>
              </div>
            </dl>

            <p className="text-sm text-muted-foreground">
              {formatCredits(view.credits.remaining)} left until the period resets.
            </p>

            <p className="text-sm text-muted-foreground">{allowance}</p>
          </section>

          {planEnds === null ? null : <p className="text-sm">{planEnds}</p>}

          <Link
            href={routes.dashboardBillingInvoices}
            className="text-sm font-medium underline underline-offset-4"
          >
            View invoices
          </Link>
        </CardContent>

        {!!view.canManage && !!liveSubscription && (
          <CardFooter>
            <ManageForm label="Manage card and cancellation" />
          </CardFooter>
        )}
      </Card>

      <section aria-label="Available plans" className="stack">
        <h2 className="font-display text-h3 font-semibold">Plans</h2>
        {chosenCard === undefined || chosenCard.current ? null : (
          <Alert>
            <AlertDescription>
              You chose the {chosenCard.plan.name} plan. Open its checkout below to finish; this
              organization stays on {view.plan.name} until the payment is confirmed.
            </AlertDescription>
          </Alert>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {view.plans.map((card) => (
            <PlanCard
              key={card.plan.id}
              card={card}
              canManage={view.canManage}
              liveSubscription={liveSubscription}
              requested={card.plan.id === chosenCard?.plan.id}
            />
          ))}
        </div>
      </section>
    </>
  );
}
