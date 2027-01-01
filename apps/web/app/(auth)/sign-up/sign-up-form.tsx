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

import { signUpAction } from "../actions";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

export function SignUpForm({ redirectTo }: { redirectTo?: string }) {
  const [state, formAction, pending] = useActionState(
    signUpAction,
    initialFormState({ name: "", email: "" }),
  );
  const nameError = state.fieldErrors.name;
  const emailError = state.fieldErrors.email;
  const passwordError = state.fieldErrors.password;
  const passwordDescribedBy =
    passwordError === undefined ? "password-description" : "password-description password-error";

  return (
    <form action={formAction} className="stack">
      <input type="hidden" name="redirectTo" value={redirectTo ?? ""} />
      <FieldGroup>
        <Field data-invalid={nameError !== undefined}>
          <FieldLabel htmlFor="name">Name</FieldLabel>
          <Input
            id="name"
            name="name"
            autoComplete="name"
            placeholder="Ada Lovelace"
            defaultValue={state.values.name}
            aria-describedby={nameError === undefined ? undefined : "name-error"}
            required
          />
          {nameError !== undefined && <FieldError id="name-error">{nameError}</FieldError>}
        </Field>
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
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
