"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Badge } from "@konopskidev/ui/components/badge";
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
import { MODEL_PROVIDERS, SECRET_USE_CASES } from "@v2/contracts";
import type { OrganizationSecretsView, SecretUseCase, SecretView } from "@v2/contracts";
import { useActionState, useCallback } from "react";

import { updateSecretAction } from "../actions";
import type { UpdateSecretFormState } from "../formState";

import { ErrorText } from "@/src/ui/errors/ErrorText";
import { initialFormState } from "@/src/ui/forms/formState";

const UNCONFIGURED: SecretView = {
  mask: "",
  provider: "openai",
  baseUrl: null,
  modelName: "",
  configured: false,
  lastFailureReason: null,
  lastFailedAt: null,
};

const EMPTY_VIEW: OrganizationSecretsView = {
  chat: UNCONFIGURED,
  title: UNCONFIGURED,
};

const SECTION_COPY: Record<SecretUseCase, { title: string; description: string }> = {
  chat: {
    title: "Chat model",
    description: "The provider, endpoint, model and key that answer chat messages.",
  },
  title: {
    title: "Title model",
    description: "The provider, endpoint, model and key that name new chat threads.",
  },
};

function SecretSection({
  useCase,
  secret,
  canEdit,
}: {
  useCase: SecretUseCase;
  secret: SecretView;
  canEdit: boolean;
}) {
  const submit = useCallback(
    async (previous: UpdateSecretFormState, formData: FormData) => {
      const next = await updateSecretAction(previous, formData);
      if (next.error === null) {
        toast.success(useCase === "chat" ? "Chat secret saved." : "Title secret saved.", {
          id: `secret-save:${useCase}`,
        });
      }
      return next;
    },
    [useCase],
  );
  const [state, formAction, pending] = useActionState(
    submit,
    initialFormState({
      useCase,
      provider: secret.provider,
      baseUrl: secret.baseUrl ?? "",
      modelName: secret.modelName,
    }),
  );
  const copy = SECTION_COPY[useCase];
  const saveLabel = pending ? "Saving…" : `Save ${useCase} secret`;

  if (!canEdit) {
    return (
      <section className="stack">
        <h3 className="font-medium">{copy.title}</h3>
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="secondary">{secret.configured ? "configured" : "not configured"}</Badge>
          {secret.mask.length > 0 && <span className="font-mono text-sm">{secret.mask}</span>}
        </div>
        {!!secret.configured && (
          <p className="text-muted-foreground text-sm">
            {secret.provider}
            {secret.modelName.length > 0 ? ` · ${secret.modelName}` : ""}
            {secret.baseUrl !== null ? ` · ${secret.baseUrl}` : ""}
          </p>
        )}
        {!!secret.lastFailureReason && (
          <Alert variant="destructive">
            <AlertDescription>{secret.lastFailureReason}</AlertDescription>
          </Alert>
        )}
      </section>
    );
  }

  const modelNameError = state.fieldErrors.modelName;
  const modelNameDescribedBy =
    modelNameError === undefined ? undefined : `${useCase}-model-name-error`;
  const keyError = state.fieldErrors.key;
  const keyDescribedBy =
    keyError === undefined
      ? `${useCase}-key-description`
      : `${useCase}-key-description ${useCase}-key-error`;

  return (
    <form action={formAction} className="stack">
      <h3 className="font-medium">{copy.title}</h3>
      <p className="text-muted-foreground text-sm">{copy.description}</p>
      <input type="hidden" name="useCase" value={useCase} />
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor={`${useCase}-provider`}>Provider</FieldLabel>
          <select
            id={`${useCase}-provider`}
            name="provider"
            defaultValue={secret.provider}
            className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
          >
            {MODEL_PROVIDERS.map((provider) => (
              <option key={provider} value={provider}>
                {provider}
              </option>
            ))}
          </select>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${useCase}-base-url`}>Base URL</FieldLabel>
          <Input
            id={`${useCase}-base-url`}
            name="baseUrl"
            defaultValue={secret.baseUrl ?? ""}
            placeholder="https://api.openai.com/v1"
          />
        </Field>
        <Field data-invalid={modelNameError !== undefined}>
          <FieldLabel htmlFor={`${useCase}-model-name`}>Model name</FieldLabel>
          <Input
            id={`${useCase}-model-name`}
            name="modelName"
            defaultValue={secret.modelName}
            aria-describedby={modelNameDescribedBy}
            required
          />
          <FieldError id={`${useCase}-model-name-error`}>{modelNameError}</FieldError>
        </Field>
        <Field data-invalid={keyError !== undefined}>
          <FieldLabel htmlFor={`${useCase}-key`}>API key</FieldLabel>
          <Input
            id={`${useCase}-key`}
            name="key"
            type="password"
            autoComplete="off"
            placeholder={secret.configured ? secret.mask : "sk-..."}
            aria-describedby={keyDescribedBy}
          />
          <FieldDescription id={`${useCase}-key-description`}>
            {secret.configured
              ? `A key is stored (${secret.mask}). Leave this field empty to keep it.`
              : "The key is encrypted before it is stored and never shown again."}
          </FieldDescription>
          <FieldError id={`${useCase}-key-error`}>{keyError}</FieldError>
        </Field>
      </FieldGroup>

      {!!secret.lastFailureReason && (
        <Alert variant="destructive">
          <AlertDescription>Last failure: {secret.lastFailureReason}</AlertDescription>
        </Alert>
      )}

      <ErrorText>{state.error}</ErrorText>

      <Button type="submit" disabled={pending} className="self-start">
        {saveLabel}
      </Button>
    </form>
  );
}

export function SecretsForm({
  view,
  canEdit,
}: {
  view: OrganizationSecretsView | null;
  canEdit: boolean;
}) {
  const secrets = view ?? EMPTY_VIEW;

  return (
    <div className="stack">
      {SECRET_USE_CASES.map((useCase) => (
        <SecretSection
          key={useCase}
          useCase={useCase}
          secret={secrets[useCase]}
          canEdit={canEdit}
        />
      ))}
    </div>
  );
}
