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
  const duplicatesFieldError = Object.values(fieldErrors).includes(error);
  return { error: duplicatesFieldError ? null : error, fieldErrors, values };
}

export function isFormSuccess<T>(state: FormState<T>): boolean {
  return state.error === null && Object.keys(state.fieldErrors).length === 0;
}
