"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { AVATAR_SIZE_LIMIT_LABEL, ORGANIZATION_NAME_MAX } from "@v2/capabilities";
import { MEDIA_TYPE_LIST_LABEL } from "@v2/contracts";
import { useActionState } from "react";

import { updateOrganizationAction } from "../actions";

import { EMPTY_AUTH_FORM_STATE } from "@/src/server/identity/formState";
import { initialsOf } from "@/src/ui/initials";

export function OrganizationForm({
  name,
  logo,
  address,
  canRename,
  canEditLogo,
}: {
  name: string;
  logo: string | null;
  address: string;
  canRename: boolean;
  canEditLogo: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    updateOrganizationAction,
    EMPTY_AUTH_FORM_STATE,
  );
  const nameFieldId = canRename ? "organization-name" : undefined;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <Avatar className="size-14 rounded-md">
          {logo !== null && <AvatarImage src={logo} alt="" />}
          <AvatarFallback className="rounded-md">{initialsOf(name)}</AvatarFallback>
        </Avatar>
        <p className="text-muted-foreground text-sm">
          The picture shows wherever the account appears.
        </p>
      </div>

      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={nameFieldId}>Organization name</FieldLabel>
          {canRename ? (
            <Input
              id="organization-name"
              name="name"
              defaultValue={name}
              maxLength={ORGANIZATION_NAME_MAX}
              required
            />
          ) : (
            <p className="text-sm">{name}</p>
          )}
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

      {!!(canRename || canEditLogo) && (
        <Button type="submit" disabled={pending} className="self-start">
          {pending ? "Saving…" : "Save organization"}
        </Button>
      )}
    </form>
  );
}
