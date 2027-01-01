"use client";

import { Button } from "@konopskidev/ui/components/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState } from "react";

import { resetPasswordAction } from "../actions";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState(
    resetPasswordAction,
    initialFormState({ password: "" }),
  );
  const passwordError = state.fieldErrors.password;
  const passwordDescribedBy =
    passwordError === undefined ? "password-description" : "password-description password-error";

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="token" value={token} />
      <FieldGroup>
        <Field data-invalid={passwordError !== undefined}>
          <FieldLabel htmlFor="password">New password</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={8}
            aria-describedby={passwordDescribedBy}
            required
          />
          <FieldDescription id="password-description">At least 8 characters.</FieldDescription>
          {passwordError !== undefined && (
            <FieldError id="password-error">{passwordError}</FieldError>
          )}
        </Field>
      </FieldGroup>

      {state.error !== null && <ErrorText>{state.error}</ErrorText>}

      <Button type="submit" disabled={pending} className="w-full">
        {!!pending && <Spinner />}
        {pending ? "Saving…" : "Set new password"}
      </Button>
    </form>
  );
}
