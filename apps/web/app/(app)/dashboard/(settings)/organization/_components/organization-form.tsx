"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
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
          <FieldLabel htmlFor="organization-name">Organization name</FieldLabel>
          <Input
            id="organization-name"
            name="name"
            defaultValue={name}
            maxLength={60}
            readOnly={!canRename}
            disabled={!canRename}
          />
          <FieldDescription>
            {canRename ? "Only the owner can rename the account." : "Only the owner renames it."}
          </FieldDescription>
        </Field>

        {!!canEditLogo && (
          <Field>
            <FieldLabel htmlFor="organization-logo">Logo</FieldLabel>
            <Input id="organization-logo" name="logo" type="file" accept="image/*" />
            <FieldDescription>PNG, JPEG, GIF, WebP or AVIF, up to 512 KB.</FieldDescription>
          </Field>
        )}

        <Field>
          <FieldLabel htmlFor="organization-address">Address</FieldLabel>
          <Input id="organization-address" value={address} readOnly disabled />
          <FieldDescription>
            A UUID minted when the account was created; it never changes.
          </FieldDescription>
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
