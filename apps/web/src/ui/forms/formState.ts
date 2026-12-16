export type FormState<T> = {
  error: string | null;
  notice?: string | null;
  values: T;
};

export function initialFormState<T extends Record<string, unknown>>(
  values: T = {} as T,
): FormState<T> {
  return { error: null, values, notice: null };
}
