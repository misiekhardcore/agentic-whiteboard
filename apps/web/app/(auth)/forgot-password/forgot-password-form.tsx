"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { toast } from "@konopskidev/ui/components/sonner";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState, useCallback } from "react";

import { requestPasswordResetAction } from "../actions";
import type { RequestPasswordResetFormState } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

const INITIAL_STATE: RequestPasswordResetFormState = initialFormState({ email: "" });

export function ForgotPasswordForm() {
  const submit = useCallback(
    async (previous: RequestPasswordResetFormState, formData: FormData) => {
      const next = await requestPasswordResetAction(previous, formData);
      if (next.error === null) {
        toast.success("If that address has an account, a reset link is on its way.", {
          id: `password-reset:${next.values.email ?? ""}`,
        });
      }
      return next;
    },
    [],
  );
  const [state, formAction, pending] = useActionState(submit, INITIAL_STATE);
  const emailError = state.fieldErrors.email;

  return (
    <form action={formAction} className="stack">
      <FieldGroup>
        <Field data-invalid={emailError !== undefined}>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            defaultValue={state.values.email}
            aria-describedby={emailError === undefined ? undefined : "email-error"}
            required
          />
          <FieldError id="email-error">{emailError}</FieldError>
        </Field>
      </FieldGroup>

      <ErrorText>{state.error}</ErrorText>

      <Button type="submit" disabled={pending} className="w-full">
        {!!pending && <Spinner />}
        {pending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
