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
import { toast } from "@konopskidev/ui/components/sonner";
import { PASSWORD_MIN_LENGTH } from "@v2/capabilities";
import Link from "next/link";
import { useActionState, useCallback } from "react";

import { changePasswordAction, signOutEverywhereAction } from "../actions";
import { EMPTY_CHANGE_PASSWORD_FORM_STATE, type ChangePasswordFormState } from "../formState";

import { routes } from "@/src/routes";
import { ErrorText } from "@/src/ui/errors/ErrorText";

export function SecurityForm({ hasPassword }: { hasPassword: boolean }) {
  const submit = useCallback(async (previous: ChangePasswordFormState, formData: FormData) => {
    const next = await changePasswordAction(previous, formData);
    if (next.error === null) {
      toast.success("Password changed. Every other session has ended.", {
        id: "password-change",
      });
    }
    return next;
  }, []);
  const [state, formAction, pending] = useActionState(submit, EMPTY_CHANGE_PASSWORD_FORM_STATE);
  const currentPasswordError = state.fieldErrors.currentPassword;
  const newPasswordError = state.fieldErrors.newPassword;
  const newPasswordDescribedBy =
    newPasswordError === undefined
      ? "new-password-description"
      : "new-password-description new-password-error";

  return (
    <div className="stack">
      {hasPassword ? (
        <form action={formAction} className="stack">
          <FieldGroup>
            <Field data-invalid={currentPasswordError !== undefined}>
              <FieldLabel htmlFor="current-password">Current password</FieldLabel>
              <Input
                id="current-password"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                aria-describedby={
                  currentPasswordError === undefined ? undefined : "current-password-error"
                }
                required
              />
              <FieldError id="current-password-error">{currentPasswordError}</FieldError>
            </Field>
            <Field data-invalid={newPasswordError !== undefined}>
              <FieldLabel htmlFor="new-password">New password</FieldLabel>
              <Input
                id="new-password"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                aria-describedby={newPasswordDescribedBy}
                required
              />
              <FieldDescription id="new-password-description">
                At least {PASSWORD_MIN_LENGTH} characters.
              </FieldDescription>
              <FieldError id="new-password-error">{newPasswordError}</FieldError>
            </Field>
            <Field>
              <FieldLabel htmlFor="confirm-password">Confirm the new password</FieldLabel>
              <Input
                id="confirm-password"
                name="confirmPassword"
                type="password"
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                required
              />
            </Field>
          </FieldGroup>

          <ErrorText>{state.error}</ErrorText>

          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "Changing…" : "Change password"}
          </Button>
        </form>
      ) : (
        <p className="text-muted-foreground text-sm">
          You sign in with a provider, so your sign-in has no password.{" "}
          <Link href={routes.forgotPassword} className="underline underline-offset-4">
            Set one with Forgot password
          </Link>
          .
        </p>
      )}

      <form action={signOutEverywhereAction} className="border-t border-border pt-4">
        <Button type="submit" variant="outline">
          Sign out everywhere
        </Button>
        <p className="text-muted-foreground mt-2 text-sm">
          Revokes every session, including this one, and returns you to sign in.
        </p>
      </form>
    </div>
  );
}
