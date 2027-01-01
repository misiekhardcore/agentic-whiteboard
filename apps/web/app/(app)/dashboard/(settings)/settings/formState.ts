import type { Preferences } from "@v2/capabilities";

export type UpdateProfileFormState = {
  error: string | null;
  notice?: string | null;
};

export const EMPTY_UPDATE_PROFILE_FORM_STATE: UpdateProfileFormState = { error: null };

export type UpdatePreferencesFormState = {
  error: string | null;
  notice?: string | null;
  values: Preferences;
};

export type ChangePasswordFormState = {
  error: string | null;
  notice?: string | null;
};

export const EMPTY_CHANGE_PASSWORD_FORM_STATE: ChangePasswordFormState = { error: null };
