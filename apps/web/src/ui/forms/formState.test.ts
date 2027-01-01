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

  it("carries the error message, the field errors and the values", () => {
    expect(
      failedFormState({ email: "ada" }, "Enter a valid email address.", {
        email: "Enter a valid email address.",
      }),
    ).toEqual({
      error: "Enter a valid email address.",
      fieldErrors: { email: "Enter a valid email address." },
      values: { email: "ada" },
    });
  });
});
