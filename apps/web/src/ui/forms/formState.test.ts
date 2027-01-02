import { describe, expect, it } from "vitest";

import { failedFormState, initialFormState, refusedFormState } from "./formState";

describe("formState", () => {
  it("starts with no error, no field errors and the given values", () => {
    expect(initialFormState({ email: "" })).toEqual({
      error: null,
      fieldErrors: {},
      values: { email: "" },
    });
  });

  it("turns a form error into a form-level error", () => {
    expect(failedFormState({ email: "ada" }, "Incorrect email or password.")).toEqual({
      error: "Incorrect email or password.",
      fieldErrors: {},
      values: { email: "ada" },
    });
  });

  it("keeps a form error and field errors together", () => {
    expect(
      failedFormState({ email: "ada" }, "Check the form.", {
        email: "Enter a valid email address.",
      }),
    ).toEqual({
      error: "Check the form.",
      fieldErrors: { email: "Enter a valid email address." },
      values: { email: "ada" },
    });
  });

  it("classifies a refusal with field errors as field errors only", () => {
    expect(
      refusedFormState(
        { email: "ada" },
        {
          error: "Enter a valid email address.",
          fieldErrors: { email: "Enter a valid email address." },
        },
      ),
    ).toEqual({
      error: null,
      fieldErrors: { email: "Enter a valid email address." },
      values: { email: "ada" },
    });
  });

  it("classifies a refusal without field errors as a form-level error", () => {
    expect(refusedFormState({ email: "ada" }, { error: "Incorrect email or password." })).toEqual({
      error: "Incorrect email or password.",
      fieldErrors: {},
      values: { email: "ada" },
    });
  });
});
