"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState } from "react";

import { checkoutAction, portalAction } from "../actions";
import type { BillingFormState } from "../actions";

const EMPTY_FORM_STATE: BillingFormState = { error: null };

/** Opens checkout for one plan. The button says Upgrade unless the person already chose this plan. */
export function UpgradeForm({ planId, label = "Upgrade" }: { planId: string; label?: string }) {
  const [state, formAction, pending] = useActionState(checkoutAction, EMPTY_FORM_STATE);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="planId" value={planId} />
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? <Spinner /> : null}
        {pending ? "Opening checkout…" : label}
      </Button>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

/** Opens the provider's portal: the card, the invoices and the cancellation. */
export function ManageForm({ label = "Manage" }: { label?: string }) {
  const [state, formAction, pending] = useActionState(portalAction, EMPTY_FORM_STATE);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <Button type="submit" variant="outline" disabled={pending} className="self-start">
        {pending ? <Spinner /> : null}
        {pending ? "Opening…" : label}
      </Button>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}
