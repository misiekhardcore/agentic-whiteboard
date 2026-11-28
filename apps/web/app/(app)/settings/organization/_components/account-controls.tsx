"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { useActionState } from "react";

import { resendVerificationAction, switchAccountAction } from "../actions";

import { EMPTY_AUTH_FORM_STATE } from "@/src/server/identity/formState";

/** Opens another account the person belongs to by changing the session only. */
export function SwitchAccountForm({
  organizationId,
  label = "Manage",
}: {
  organizationId: string;
  label?: string;
}) {
  const [state, formAction, pending] = useActionState(switchAccountAction, EMPTY_AUTH_FORM_STATE);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="organizationId" value={organizationId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {pending ? "Opening…" : label}
      </Button>
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : null}
    </form>
  );
}

/** One resend per ten minutes per address; the refusal names the wait. */
export function ResendVerificationForm() {
  const [state, formAction, pending] = useActionState(
    resendVerificationAction,
    EMPTY_AUTH_FORM_STATE,
  );

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <Button type="submit" variant="outline" size="sm" disabled={pending} className="self-start">
        {pending ? "Sending…" : "Resend verification email"}
      </Button>
      {state.error ? (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      ) : null}
      {state.notice ? (
        <Alert>
          <AlertDescription>{state.notice}</AlertDescription>
        </Alert>
      ) : null}
    </form>
  );
}
