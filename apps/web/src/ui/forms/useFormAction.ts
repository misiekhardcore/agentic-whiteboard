import { useActionState } from "react";

import type { FormState } from "./formState";

export type FormAction<T extends Record<string, unknown>> = (
  previous: FormState<T>,
  formData: FormData,
) => Promise<FormState<T>>;

export function useFormAction<T extends Record<string, unknown>>(
  action: FormAction<T>,
  initialState: FormState<NoInfer<T>>,
  onSuccess?: (result: FormState<T>, formData: FormData) => void,
) {
  return useActionState(async (previous: FormState<T>, formData: FormData) => {
    const next = await action(previous, formData);
    if (next.error === null) onSuccess?.(next, formData);
    return next;
  }, initialState);
}
