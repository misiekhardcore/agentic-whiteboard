"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState } from "react";

import { signInAction } from "../actions";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

export function SignInForm({ redirectTo }: { redirectTo?: string }) {
  const [state, formAction, pending] = useActionState(
    signInAction,
    initialFormState({ email: "", password: "" }),
  );
  const emailError = state.fieldErrors.email;
  const passwordError = state.fieldErrors.password;

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="redirectTo" value={redirectTo ?? ""} />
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
          {emailError !== undefined && <FieldError id="email-error">{emailError}</FieldError>}
        </Field>
        <Field data-invalid={passwordError !== undefined}>
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            aria-describedby={passwordError === undefined ? undefined : "password-error"}
            required
          />
          {passwordError !== undefined && (
            <FieldError id="password-error">{passwordError}</FieldError>
          )}
        </Field>
      </FieldGroup>

      {state.error !== null && <ErrorText>{state.error}</ErrorText>}

      <Button type="submit" disabled={pending} className="w-full">
        {!!pending && <Spinner />}
        {pending ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  );
}
