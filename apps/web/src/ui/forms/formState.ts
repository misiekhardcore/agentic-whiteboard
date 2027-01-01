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
