"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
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
import { AVATAR_SIZE_LIMIT_LABEL, ORGANIZATION_NAME_MAX } from "@v2/capabilities";
import { MEDIA_TYPE_LIST_LABEL } from "@v2/contracts";
import { useActionState, useCallback } from "react";

import { updateOrganizationAction } from "../actions";
import type { UpdateOrganizationFormState } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";
import { initialsOf } from "@/src/ui/initials";

export function OrganizationForm({
  organizationId,
  name,
  logo,
  address,
  canRename,
  canEditLogo,
}: {
  organizationId: string;
  name: string;
  logo: string | null;
  address: string;
  canRename: boolean;
  canEditLogo: boolean;
}) {
  const submit = useCallback(
    async (previous: UpdateOrganizationFormState, formData: FormData) => {
      const next = await updateOrganizationAction(previous, formData);
      if (next.error === null) {
        toast.success("Organization saved.", { id: `organization-update:${organizationId}` });
      }
      return next;
    },
    [organizationId],
  );
  const [state, formAction, pending] = useActionState(submit, initialFormState({ name }));
  const nameFieldId = canRename ? "organization-name" : undefined;
  const nameError = state.fieldErrors.name;

  return (
    <form action={formAction} className="stack">
      <div className="flex items-center gap-4">
        <Avatar className="size-14 rounded-md">
          {logo !== null && <AvatarImage src={logo} alt="" />}
          <AvatarFallback className="rounded-md">{initialsOf(name)}</AvatarFallback>
        </Avatar>
        <p className="text-muted-foreground text-sm">
          The picture shows wherever the organization appears.
        </p>
      </div>

      <FieldGroup>
        <Field data-invalid={nameError !== undefined}>
          <FieldLabel htmlFor={nameFieldId}>Organization name</FieldLabel>
          {canRename ? (
            <Input
              id="organization-name"
              name="name"
              defaultValue={name}
              maxLength={ORGANIZATION_NAME_MAX}
              aria-describedby={nameError === undefined ? undefined : "organization-name-error"}
              required
            />
          ) : (
            <p className="text-sm">{name}</p>
          )}
          {!!canRename && <FieldError id="organization-name-error">{nameError}</FieldError>}
        </Field>

        {!!canEditLogo && (
          <Field>
            <FieldLabel htmlFor="organization-logo">Logo</FieldLabel>
            <Input id="organization-logo" name="logo" type="file" accept="image/*" />
            <FieldDescription>
              {MEDIA_TYPE_LIST_LABEL}, up to {AVATAR_SIZE_LIMIT_LABEL}.
            </FieldDescription>
          </Field>
        )}

        <Field>
          <FieldLabel>Address</FieldLabel>
          <p className="text-sm">{address}</p>
        </Field>
      </FieldGroup>

      <ErrorText>{state.error}</ErrorText>

      {!!(canRename || canEditLogo) && (
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? "Saving…" : "Save organization"}
        </Button>
      )}
    </form>
  );
}
