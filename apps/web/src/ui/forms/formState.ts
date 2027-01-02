export type FormState<T> = {
  error: string | null;
  fieldErrors: Record<string, string>;
  values: T;
};

export const EMPTY_FORM_VALUES: Record<string, never> = {};

export function initialFormState<T extends Record<string, unknown>>(values: T): FormState<T> {
  return { error: null, fieldErrors: {}, values };
}

export function failedFormState<T extends Record<string, unknown>>(
  values: T,
  error: string,
  fieldErrors: Record<string, string> = {},
): FormState<T> {
  return { error, fieldErrors, values };
}

export function refusedFormState<T extends Record<string, unknown>>(
  values: T,
  refusal: { error: string; fieldErrors?: Record<string, string> | undefined },
): FormState<T> {
  const fieldErrors = refusal.fieldErrors ?? {};
  if (Object.keys(fieldErrors).length > 0) {
    return { error: null, fieldErrors, values };
  }

  return { error: refusal.error, fieldErrors: {}, values };
}

export function isFormSuccess<T>(state: FormState<T>): boolean {
  return state.error === null && Object.keys(state.fieldErrors).length === 0;
}
