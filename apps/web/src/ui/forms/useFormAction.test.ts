import { beforeEach, describe, expect, it, vi } from "vitest";

import { failedFormState, initialFormState, refusedFormState } from "./formState";
import type { FormState } from "./formState";
import { useFormAction } from "./useFormAction";

type NameState = FormState<{ name: string }>;
type NameAction = (previous: NameState, formData: FormData) => Promise<NameState>;

const react = vi.hoisted(() => ({
  action: null as NameAction | null,
}));

vi.mock("react", () => ({
  useActionState(action: NameAction, initial: NameState) {
    react.action = action;
    return [initial, action, false];
  },
}));

describe("useFormAction", () => {
  beforeEach(() => {
    react.action = null;
  });

  it("calls onSuccess with the result after a success", async () => {
    const result = initialFormState({ name: "Ada" });
    const onSuccess = vi.fn();
    const formData = new FormData();

    useFormAction(() => Promise.resolve(result), initialFormState({ name: "" }), onSuccess);

    await expect(react.action?.(initialFormState({ name: "" }), formData)).resolves.toEqual(result);
    expect(onSuccess).toHaveBeenCalledWith(result);
  });

  it("does not call onSuccess when the action returns a form error", async () => {
    const result = failedFormState({ name: "" }, "Nope.");
    const onSuccess = vi.fn();
    const formData = new FormData();

    useFormAction(() => Promise.resolve(result), initialFormState({ name: "" }), onSuccess);

    await expect(react.action?.(initialFormState({ name: "" }), formData)).resolves.toEqual(result);
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("does not call onSuccess when the action returns only a field error", async () => {
    const result = refusedFormState(
      { name: "" },
      {
        error: "Give yourself a display name.",
        fieldErrors: { name: "Give yourself a display name." },
      },
    );
    const onSuccess = vi.fn();
    const formData = new FormData();

    useFormAction(() => Promise.resolve(result), initialFormState({ name: "" }), onSuccess);

    await expect(react.action?.(initialFormState({ name: "" }), formData)).resolves.toEqual(result);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
