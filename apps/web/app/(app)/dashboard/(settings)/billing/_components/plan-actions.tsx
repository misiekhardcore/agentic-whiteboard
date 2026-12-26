"use client";

import { Button } from "@konopskidev/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@konopskidev/ui/components/sheet";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { CHANGE_KEYS } from "@v2/contracts";
import { useRouter } from "next/navigation";
import { useActionState, useCallback, useMemo, useState, useTransition } from "react";

import { checkoutAction, portalAction } from "../actions";

import { useOptionalChangesDispatch } from "@/src/ui/changes/ChangesProvider";

const EMPTY_FORM_STATE = { error: null, clientSecret: null };
const REFRESH_DELAYS_MS = [500, 2_000, 4_000, 7_000];

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

function stripeInBrowser(): ReturnType<typeof loadStripe> | null {
  return typeof window === "undefined" || publishableKey === "" ? null : loadStripe(publishableKey);
}

export function UpgradeForm({
  planId,
  planName,
  label = "Upgrade",
}: {
  planId: string;
  planName: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState(false);
  const [pending, startTransition] = useTransition();
  const [stripe] = useState(stripeInBrowser);
  const router = useRouter();
  const announceChanges = useOptionalChangesDispatch();

  const submit = useCallback(
    (formData: FormData) => {
      startTransition(async () => {
        const result = await checkoutAction(EMPTY_FORM_STATE, formData);

        if (result.clientSecret === null) {
          setError(result.error);
          return;
        }

        setError(null);
        setClientSecret(result.clientSecret);
        setOpen(true);
      });
    },
    [startTransition],
  );

  const complete = useCallback(() => {
    setPaid(true);
    setOpen(false);

    for (const delay of REFRESH_DELAYS_MS) {
      window.setTimeout(() => {
        if (announceChanges === null) {
          router.refresh();
          return;
        }
        announceChanges([CHANGE_KEYS.credits]);
      }, delay);
    }
  }, [announceChanges, router]);

  const options = useMemo(
    () => (clientSecret === null ? null : { clientSecret, onComplete: complete }),
    [clientSecret, complete],
  );
  const buttonLabel = pending ? "Opening checkout…" : label;

  return (
    <>
      <form action={submit} className="stack-tight">
        <input type="hidden" name="planId" value={planId} />
        <Button type="submit" disabled={pending} className="self-start">
          {!!pending && <Spinner />}
          {buttonLabel}
        </Button>
        {!!error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {!!paid && (
          <p role="status" className="text-sm text-muted-foreground">
            Payment received. This page updates as soon as the provider confirms it.
          </p>
        )}
      </form>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-xl">
          <SheetHeader>
            <SheetTitle>{planName} checkout</SheetTitle>
            <SheetDescription>
              Pay with a card. This organization stays on its current plan until the provider
              confirms the payment.
            </SheetDescription>
          </SheetHeader>

          <div className="px-4 pb-4">
            {options === null || stripe === null ? (
              <p className="text-sm text-destructive">
                {stripe === null
                  ? "Checkout is not configured: set NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY."
                  : "Checkout is starting…"}
              </p>
            ) : (
              <EmbeddedCheckoutProvider stripe={stripe} options={options}>
                <EmbeddedCheckout />
              </EmbeddedCheckoutProvider>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

export function ManageForm({ label = "Manage" }: { label?: string }) {
  const [state, formAction, pending] = useActionState(portalAction, EMPTY_FORM_STATE);
  const buttonLabel = pending ? "Opening…" : label;

  return (
    <form action={formAction} className="stack-tight">
      <Button type="submit" variant="outline" disabled={pending} className="self-start">
        {!!pending && <Spinner />}
        {buttonLabel}
      </Button>
      {!!state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
    </form>
  );
}
