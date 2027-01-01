import type { FormState } from "@/src/ui/forms/formState";

export type CreateOrganizationFormState = FormState<{ name?: string }>;

export type InviteMemberFormState = FormState<{ email?: string; role?: string }>;

export type RemoveMemberFormState = FormState<{ memberId?: string }>;

export type ChangeMemberRoleFormState = FormState<{ memberId?: string; role?: string }>;

export type SwitchOrganizationFormState = FormState<{ organizationId?: string }>;

export type ResendVerificationFormState = FormState<Record<string, never>>;

export type UpdateOrganizationFormState = FormState<{ name?: string }>;

export type UpdateSecretFormState = FormState<{
  useCase?: string;
  provider?: string;
  baseUrl?: string;
  modelName?: string;
}>;
