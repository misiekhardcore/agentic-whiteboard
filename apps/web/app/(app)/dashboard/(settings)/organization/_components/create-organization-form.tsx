"use client";

import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { toast } from "@konopskidev/ui/components/sonner";
import { Spinner } from "@konopskidev/ui/components/spinner";
import { useActionState, useCallback } from "react";

import { createOrganizationAction } from "../actions";
import type { CreateOrganizationFormState } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

export function CreateOrganizationForm() {
  const submit = useCallback(async (previous: CreateOrganizationFormState, formData: FormData) => {
    const next = await createOrganizationAction(previous, formData);
    if (next.error === null) {
      const value = formData.get("name");
      const name = typeof value === "string" ? value.trim() : "";
      toast.success("Organization created.", { id: `organization-create:${name}` });
    }
    return next;
  }, []);
  const [state, formAction, pending] = useActionState(submit, initialFormState({ name: "" }));
  const nameError = state.fieldErrors.name;

  return (
    <form action={formAction} className="stack">
      <FieldGroup>
        <Field data-invalid={nameError !== undefined}>
          <FieldLabel htmlFor="organization-name">Organization name</FieldLabel>
          <Input
            id="organization-name"
            name="name"
            autoComplete="organization"
            placeholder="Product design"
            maxLength={60}
            defaultValue={state.values.name}
            aria-describedby={nameError === undefined ? undefined : "organization-name-error"}
            required
          />
          <FieldError id="organization-name-error">{nameError}</FieldError>
        </Field>
      </FieldGroup>

      <ErrorText>{state.error}</ErrorText>

      <Button type="submit" disabled={pending} className="self-start">
        {!!pending && <Spinner />}
        {pending ? "Creating…" : "Create organization"}
      </Button>
    </form>
  );
}
