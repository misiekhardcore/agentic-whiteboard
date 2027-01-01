"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { useActionState } from "react";

import { resendVerificationAction, switchOrganizationAction } from "../actions";

import { initialFormState } from "@/src/ui/forms/formState";

export function SwitchOrganizationForm({
  organizationId,
  label = "Manage",
}: {
  organizationId: string;
  label?: string;
}) {
  const [state, formAction, pending] = useActionState(
    switchOrganizationAction,
    initialFormState({ organizationId }),
  );
  const buttonLabel = pending ? "Opening…" : label;

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="organizationId" value={organizationId} />
      <Button type="submit" variant="outline" size="sm" disabled={pending}>
        {buttonLabel}
      </Button>
      {state.error !== null && (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

export function ResendVerificationForm() {
  const [state, formAction, pending] = useActionState(
    resendVerificationAction,
    initialFormState({}),
  );

  return (
    <form action={formAction} className="stack">
      <Button type="submit" variant="outline" size="sm" disabled={pending} className="self-start">
        {pending ? "Sending…" : "Resend verification email"}
      </Button>
      {state.error !== null && (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      {!!state.notice && (
        <Alert>
          <AlertDescription>{state.notice}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
