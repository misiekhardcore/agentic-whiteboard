"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { PASSWORD_MIN_LENGTH } from "@v2/capabilities";
import Link from "next/link";
import { useActionState } from "react";

import { changePasswordAction, signOutEverywhereAction } from "../actions";

import { routes } from "@/src/routes";
import { EMPTY_AUTH_FORM_STATE } from "@/src/server/identity/formState";

export function SecurityForm({ hasPassword }: { hasPassword: boolean }) {
  const [state, formAction, pending] = useActionState(changePasswordAction, EMPTY_AUTH_FORM_STATE);

  return (
    <div className="flex flex-col gap-6">
      {hasPassword ? (
        <form action={formAction} className="flex flex-col gap-4">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="current-password">Current password</FieldLabel>
              <Input
                id="current-password"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="new-password">New password</FieldLabel>
              <Input
                id="new-password"
                name="newPassword"
                type="password"
                autoComplete="new-password"
                minLength={PASSWORD_MIN_LENGTH}
                required
              />
              <FieldDescription>At least {PASSWORD_MIN_LENGTH} characters.</FieldDescription>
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

          <Button type="submit" disabled={pending} className="self-start">
            {pending ? "Changing…" : "Change password"}
          </Button>
        </form>
      ) : (
        <p className="text-muted-foreground text-sm">
          You sign in with a provider, so this account has no password.{" "}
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
