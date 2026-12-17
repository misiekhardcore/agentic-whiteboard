"use client";

import { Alert, AlertDescription } from "@konopskidev/ui/components/alert";
import { Badge } from "@konopskidev/ui/components/badge";
import { Button } from "@konopskidev/ui/components/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@konopskidev/ui/components/field";
import { Input } from "@konopskidev/ui/components/input";
import { MODEL_PROVIDERS } from "@v2/contracts";
import type { ModelConfigView } from "@v2/contracts";
import { useActionState } from "react";

import { updateModelConfigAction } from "../actions";

import { initialFormState } from "@/src/ui/forms/formState";

const UNCONFIGURED: ModelConfigView = {
  mask: "",
  provider: "openai",
  baseUrl: null,
  modelName: "",
  configured: false,
  lastFailureReason: null,
  lastFailedAt: null,
};

export function ModelConfigForm({
  view,
  canEdit,
}: {
  view: ModelConfigView | null;
  canEdit: boolean;
}) {
  const config = view ?? UNCONFIGURED;
  const [state, formAction, pending] = useActionState(
    updateModelConfigAction,
    initialFormState({
      provider: config.provider,
      baseUrl: config.baseUrl ?? "",
      modelName: config.modelName,
      key: "",
    }),
  );

  if (!canEdit) {
    return (
      <div className="stack">
        <div className="flex flex-wrap items-center gap-3">
          <Badge variant="secondary">{config.configured ? "configured" : "not configured"}</Badge>
          {config.mask.length > 0 && <span className="font-mono text-sm">{config.mask}</span>}
        </div>
        {!!config.configured && (
          <p className="text-muted-foreground text-sm">
            {config.provider}
            {config.modelName.length > 0 ? ` · ${config.modelName}` : ""}
          </p>
        )}
        {!!config.lastFailureReason && (
          <Alert variant="destructive">
            <AlertDescription>{config.lastFailureReason}</AlertDescription>
          </Alert>
        )}
      </div>
    );
  }

  return (
    <form action={formAction} className="stack">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="model-provider">Provider</FieldLabel>
          <select
            id="model-provider"
            name="provider"
            defaultValue={config.provider}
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
          <FieldLabel htmlFor="model-base-url">Base URL</FieldLabel>
          <Input
            id="model-base-url"
            name="baseUrl"
            defaultValue={config.baseUrl ?? ""}
            placeholder="https://api.openai.com/v1"
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="model-name">Model name</FieldLabel>
          <Input id="model-name" name="modelName" defaultValue={config.modelName} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="model-key">API key</FieldLabel>
          <Input
            id="model-key"
            name="key"
            type="password"
            autoComplete="off"
            placeholder={config.configured ? config.mask : "sk-..."}
          />
          <FieldDescription>
            {config.configured
              ? `A key is stored (${config.mask}). Leave this field empty to keep it.`
              : "The key is encrypted before it is stored and never shown again."}
          </FieldDescription>
        </Field>
      </FieldGroup>

      {!!config.lastFailureReason && (
        <Alert variant="destructive">
          <AlertDescription>Last failure: {config.lastFailureReason}</AlertDescription>
        </Alert>
      )}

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
        {pending ? "Saving…" : "Save model settings"}
      </Button>
    </form>
  );
}
