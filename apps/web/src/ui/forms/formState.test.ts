import { describe, expect, it } from "vitest";

import { failedFormState, initialFormState } from "./formState";

describe("formState", () => {
  it("starts with no error, no field errors and the given values", () => {
    expect(initialFormState({ email: "" })).toEqual({
      error: null,
      fieldErrors: {},
      values: { email: "" },
    });
  });

  it("keeps field errors out of the form-level error", () => {
    expect(
      failedFormState({ email: "ada" }, "Enter a valid email address.", {
        email: "Enter a valid email address.",
      }),
    ).toEqual({
      error: null,
      fieldErrors: { email: "Enter a valid email address." },
      values: { email: "ada" },
    });
  });

  it("keeps a separate form-level error alongside field errors", () => {
    expect(
      failedFormState({ email: "ada" }, "Check the details and try again.", {
        email: "Enter a valid email address.",
      }),
    ).toEqual({
      error: "Check the details and try again.",
      fieldErrors: { email: "Enter a valid email address." },
      values: { email: "ada" },
    });
  });

  it("keeps the form-level error when there are no field errors", () => {
    expect(failedFormState({ email: "ada" }, "Incorrect email or password.")).toEqual({
      error: "Incorrect email or password.",
      fieldErrors: {},
      values: { email: "ada" },
    });
  });
});
