"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Avatar, AvatarFallback, AvatarImage } from "@konopskidev/ui/components/avatar";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import type { PersonProfile } from "@v2/capabilities";
import { useActionState } from "react";

import { updateProfileAction } from "../actions";

import { EMPTY_AUTH_FORM_STATE } from "@/src/server/identity/formState";
import { initialsOf } from "@/src/ui/initials";

export function ProfileForm({ profile }: { profile: PersonProfile }) {
  const [state, formAction, pending] = useActionState(updateProfileAction, EMPTY_AUTH_FORM_STATE);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <Avatar className="size-14">
          {profile.image !== null && <AvatarImage src={profile.image} alt="" />}
          <AvatarFallback>{initialsOf(profile.name)}</AvatarFallback>
        </Avatar>
        <p className="text-muted-foreground text-sm">
          {profile.image === null
            ? "No picture yet; your initials stand in."
            : "Your picture shows in the header and beside your comments."}
        </p>
      </div>

      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="profile-name">Display name</FieldLabel>
          <Input
            id="profile-name"
            name="name"
            autoComplete="name"
            defaultValue={profile.name}
            maxLength={80}
            required
          />
          <FieldDescription>
            The header, comments, the audit trail and the agent read this name.
          </FieldDescription>
        </Field>

        <Field>
          <FieldLabel htmlFor="profile-picture">Picture</FieldLabel>
          <Input id="profile-picture" name="picture" type="file" accept="image/*" />
          <FieldDescription>PNG, JPEG, GIF, WebP or AVIF, up to 512 KB.</FieldDescription>
        </Field>

        {profile.image !== null && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="removePicture" />
            Remove the current picture
          </label>
        )}

        <Field>
          <FieldLabel>Email</FieldLabel>
          <Input value={profile.email} readOnly disabled />
          <FieldDescription>Your address identifies you and does not change here.</FieldDescription>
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
        {pending ? "Saving…" : "Save profile"}
      </Button>
    </form>
  );
}
