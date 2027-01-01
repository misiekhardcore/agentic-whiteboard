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
import { AVATAR_SIZE_LIMIT_LABEL, PROFILE_NAME_MAX } from "@v2/capabilities";
import type { PersonProfile } from "@v2/capabilities";
import { MEDIA_TYPE_LIST_LABEL } from "@v2/contracts";

import { updateProfileAction } from "../actions";
import { EMPTY_UPDATE_PROFILE_FORM_STATE } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { useFormAction } from "@/src/ui/forms/useFormAction";
import { initialsOf } from "@/src/ui/initials";
import { useSyncedState } from "@/src/ui/useSyncedState";

export function ProfileForm({ profile }: { profile: PersonProfile }) {
  const [state, formAction, pending] = useFormAction(
    updateProfileAction,
    EMPTY_UPDATE_PROFILE_FORM_STATE,
    () => {
      toast.success("Profile saved.", { id: "profile-save" });
    },
  );
  const [name, setName] = useSyncedState(profile.name, undefined);
  const nameError = state.fieldErrors.name;

  return (
    <form action={formAction} className="stack">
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
        <Field data-invalid={nameError !== undefined}>
          <FieldLabel htmlFor="profile-name">Display name</FieldLabel>
          <Input
            id="profile-name"
            name="name"
            autoComplete="name"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={PROFILE_NAME_MAX}
            aria-describedby={nameError === undefined ? undefined : "profile-name-error"}
            required
          />
          <FieldError id="profile-name-error">{nameError}</FieldError>
        </Field>

        <Field>
          <FieldLabel htmlFor="profile-picture">Picture</FieldLabel>
          <Input id="profile-picture" name="picture" type="file" accept="image/*" />
          <FieldDescription>
            {MEDIA_TYPE_LIST_LABEL}, up to {AVATAR_SIZE_LIMIT_LABEL}.
          </FieldDescription>
        </Field>

        {profile.image !== null && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="removePicture" />
            Remove the current picture
          </label>
        )}

        <Field>
          <FieldLabel>Email</FieldLabel>
          <p className="text-sm">{profile.email}</p>
        </Field>
      </FieldGroup>

      <ErrorText>{state.error}</ErrorText>

      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save profile"}
      </Button>
    </form>
  );
}
