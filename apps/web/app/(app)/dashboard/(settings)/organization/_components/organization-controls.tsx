"use client";

import { Button } from "@konopskidev/ui/components/button";
import { toast } from "@konopskidev/ui/components/sonner";
import { useActionState, useCallback } from "react";

import { resendVerificationAction, switchOrganizationAction } from "../actions";
import type { ResendVerificationFormState } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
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
      <ErrorText>{state.error}</ErrorText>
    </form>
  );
}

export function ResendVerificationForm() {
  const submit = useCallback(async (previous: ResendVerificationFormState, formData: FormData) => {
    const next = await resendVerificationAction(previous, formData);
    if (next.error === null) {
      toast.success("Verification link sent. Check that inbox.", {
        id: "verification-resend",
      });
    }
    return next;
  }, []);
  const [state, formAction, pending] = useActionState(
    submit,
    initialFormState<Record<string, never>>({}),
  );

  return (
    <form action={formAction} className="stack">
      <Button type="submit" variant="outline" size="sm" disabled={pending} className="self-start">
        {pending ? "Sending…" : "Resend verification email"}
      </Button>
      <ErrorText>{state.error}</ErrorText>
    </form>
  );
}
