import { useActionState } from "react";

import { isFormSuccess } from "./formState";
import type { FormState } from "./formState";

export function useFormAction<T extends Record<string, unknown>>(
  action: (previous: FormState<T>, formData: FormData) => Promise<FormState<T>>,
  initialState: FormState<NoInfer<T>>,
  onSuccess?: (result: FormState<T>) => void,
) {
  return useActionState(async (previous: FormState<T>, formData: FormData) => {
    const next = await action(previous, formData);
    if (isFormSuccess(next)) onSuccess?.(next);
    return next;
  }, initialState);
}
