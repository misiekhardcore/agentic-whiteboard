export type CreateOrganizationFormState = {
  error: string | null;
  notice?: string | null;
  values: { name?: string };
};

export type InviteMemberFormState = {
  error: string | null;
  notice?: string | null;
  values: { email?: string };
};

export type RemoveMemberFormState = {
  error: string | null;
  notice?: string | null;
};

export type ChangeMemberRoleFormState = {
  error: string | null;
  notice?: string | null;
};

export type SwitchOrganizationFormState = {
  error: string | null;
};

export type ResendVerificationFormState = {
  error: string | null;
  notice?: string | null;
};

export type UpdateOrganizationFormState = {
  error: string | null;
  notice?: string | null;
};

export type UpdateModelConfigFormState = {
  error: string | null;
  notice?: string | null;
};
