"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { toast } from "@konopskidev/ui/components/sonner";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState, useCallback } from "react";

import { inviteMemberAction } from "../actions";
import type { InviteMemberFormState } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

export function InviteMemberForm({ canInviteOwner }: { canInviteOwner: boolean }) {
  const submit = useCallback(async (previous: InviteMemberFormState, formData: FormData) => {
    const next = await inviteMemberAction(previous, formData);
    if (next.error === null) {
      const value = formData.get("email");
      const email = (typeof value === "string" ? value.trim() : "").toLowerCase();
      toast.success(`Invitation sent to ${email}.`, {
        id: `member-invite:${email}`,
      });
    }
    return next;
  }, []);
  const [state, formAction, pending] = useActionState(
    submit,
    initialFormState({ email: "", role: "member" }),
  );
  const emailError = state.fieldErrors.email;
  const roleError = state.fieldErrors.role;

  return (
    <form action={formAction} className="stack">
      <FieldGroup>
        <Field data-invalid={emailError !== undefined}>
          <FieldLabel htmlFor="invite-email">Email</FieldLabel>
          <Input
            id="invite-email"
            name="email"
            type="email"
            autoComplete="email"
            placeholder="teammate@example.com"
            defaultValue={state.values.email}
            aria-describedby={emailError === undefined ? undefined : "invite-email-error"}
            required
          />
          <FieldError id="invite-email-error">{emailError}</FieldError>
        </Field>
        <Field data-invalid={roleError !== undefined}>
          <FieldLabel htmlFor="invite-role">Role</FieldLabel>
          <select
            id="invite-role"
            name="role"
            defaultValue="member"
            aria-describedby={roleError === undefined ? undefined : "invite-role-error"}
            className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
          >
            <option value="member">Member</option>
            <option value="admin">Admin</option>
            {!!canInviteOwner && <option value="owner">Owner</option>}
          </select>
          <FieldError id="invite-role-error">{roleError}</FieldError>
        </Field>
      </FieldGroup>

      <ErrorText>{state.error}</ErrorText>

      <Button type="submit" disabled={pending} className="self-start">
        {!!pending && <Spinner />}
        {pending ? "Sending…" : "Send invitation"}
      </Button>
    </form>
  );
}
