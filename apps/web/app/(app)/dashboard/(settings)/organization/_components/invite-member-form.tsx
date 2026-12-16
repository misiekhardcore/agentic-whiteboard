"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState } from "react";

import { inviteMemberAction } from "../actions";

import { initialFormState } from "@/src/ui/forms/formState";

export function InviteMemberForm({ canInviteOwner }: { canInviteOwner: boolean }) {
  const [state, formAction, pending] = useActionState(
    inviteMemberAction,
    initialFormState({ email: "", role: "member" }),
  );

  return (
    <form action={formAction} className="stack">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="invite-email">Email</FieldLabel>
          <Input
            id="invite-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="teammate@example.com"
            defaultValue={state.values.email}
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="invite-role">Role</FieldLabel>
          <select
            id="invite-role"
            name="role"
            defaultValue="member"
            className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
            {!!canInviteOwner && <option value="owner">Owner</option>}
          </select>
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
        {!!pending && <Spinner />}
        {pending ? "Sending…" : "Send invitation"}
      </Button>
    </form>
  );
}
