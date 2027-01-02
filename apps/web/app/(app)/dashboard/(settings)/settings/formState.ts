import type { Preferences } from "@v2/capabilities";

import type { FormState } from "@/src/ui/forms/formState";

export type UpdateProfileFormState = FormState<{ name: string }>;

export type UpdatePreferencesFormState = FormState<Preferences>;

export type ChangePasswordFormState = FormState<Record<string, never>>;
