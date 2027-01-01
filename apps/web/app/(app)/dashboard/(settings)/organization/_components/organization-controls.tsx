"use client";

import { Button } from "@konopskidev/ui/components/button";
import { toast } from "@konopskidev/ui/components/sonner";
import { useActionState } from "react";

import { resendVerificationAction, switchOrganizationAction } from "../actions";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";
import { useFormAction } from "@/src/ui/forms/useFormAction";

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
  const [state, formAction, pending] = useFormAction(
    resendVerificationAction,
    initialFormState<Record<string, never>>({}),
    () => {
      toast.success("Verification link sent. Check that inbox.", {
        id: "verification-resend",
      });
    },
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
