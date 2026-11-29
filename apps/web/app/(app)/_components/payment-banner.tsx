import type { PaymentFailure } from "@v2/capabilities";

import { ManageForm } from "@/app/(app)/dashboard/(settings)/billing/_components/plan-actions";
import { formatDay, formatMoney } from "@/src/ui/billing/formatPlan";

/**
 * The failed-payment notice on every signed-in page. It names the amount and
 * the date and offers the one action that fixes it, and it does not block the
 * work the account already paid for.
 */
export function PaymentBanner({ failure }: { failure: PaymentFailure }) {
  return (
    <div role="status" className="border-b border-destructive/40 bg-destructive/5">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2 text-sm sm:px-6">
        <p className="min-w-0 flex-1">
          A payment of{" "}
          <span className="font-medium">{formatMoney(failure.amountCents, failure.currency)}</span>{" "}
          failed on <span className="font-medium">{formatDay(failure.failedAt)}</span>. Your plan
          stays active while you update the card.
        </p>
        <ManageForm label="Update card" />
      </div>
    </div>
  );
}
