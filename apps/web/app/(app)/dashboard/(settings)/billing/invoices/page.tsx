import { Badge } from "@konopskidev/ui/components/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@konopskidev/ui/components/card";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { routes } from "@/src/routes";
import { loadBillingView } from "@/src/server/billing/view";
import { requireActor } from "@/src/server/identity/actor";
import { formatDay, formatMoney } from "@/src/ui/billing/formatPlan";

export const metadata: Metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

export default async function BillingInvoicesPage() {
  const session = await requireActor();
  if (session === null) return null;

  const view = await loadBillingView(session);
  if (view === null) notFound();

  return (
    <>
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-h2 font-semibold">Invoices</h1>
        <p className="text-sm text-muted-foreground">
          Every billed period for {view.account.name}. Each opens the provider&apos;s copy.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Billing history</CardTitle>
          <CardDescription>What each period cost and whether it was paid.</CardDescription>
        </CardHeader>
        <CardContent>
          {view.invoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">No invoices yet.</p>
          ) : (
            <ul className="flex flex-col divide-y">
              {view.invoices.map((invoice) => (
                <li
                  key={invoice.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div>
                    <p className="font-medium">
                      {formatDay(invoice.periodStart)} – {formatDay(invoice.periodEnd)}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {formatMoney(invoice.amountCents, invoice.currency)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <Badge variant="secondary">{invoice.status}</Badge>
                    {invoice.hostedUrl.length === 0 ? (
                      <span className="text-sm text-muted-foreground">Not available</span>
                    ) : (
                      <a
                        href={invoice.hostedUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium underline underline-offset-4"
                      >
                        Open invoice
                      </a>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Link
        href={routes.dashboardBilling}
        className="text-sm font-medium underline underline-offset-4"
      >
        Back to billing
      </Link>
    </>
  );
}
