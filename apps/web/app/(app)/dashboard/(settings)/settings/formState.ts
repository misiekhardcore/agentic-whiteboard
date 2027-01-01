import type { Preferences } from "@v2/capabilities";

import { initialFormState } from "@/src/ui/forms/formState";
import type { FormState } from "@/src/ui/forms/formState";

export type UpdateProfileFormState = FormState<{ name?: string }>;

export const EMPTY_UPDATE_PROFILE_FORM_STATE: UpdateProfileFormState = initialFormState({
  name: "",
});

export type UpdatePreferencesFormState = FormState<Preferences>;

export type ChangePasswordFormState = FormState<Record<string, never>>;

export const EMPTY_CHANGE_PASSWORD_FORM_STATE: ChangePasswordFormState = initialFormState<
  Record<string, never>
>({});
