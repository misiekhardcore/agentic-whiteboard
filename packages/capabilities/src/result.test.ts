import { describe, expect, it } from "vitest";

import { refusal } from "./result";

describe("refusal", () => {
  it("keeps the given message for a refusal without field errors", () => {
    expect(refusal("forbidden", "Only an owner can do this.")).toEqual({
      ok: false,
      code: "forbidden",
      error: "Only an owner can do this.",
    });
  });

  it("derives the general error from the field errors", () => {
    expect(
      refusal("invalid-input", {
        name: "Give the organization a name.",
        slug: "Give the organization an address.",
      }),
    ).toEqual({
      ok: false,
      code: "invalid-input",
      error: "Give the organization a name.",
      fieldErrors: {
        name: "Give the organization a name.",
        slug: "Give the organization an address.",
      },
    });
  });

  it("keeps a hint beside the field errors", () => {
    expect(
      refusal(
        "invalid-input",
        { email: "Enter a valid email address." },
        { hint: "Fix the field it names and call it again." },
      ),
    ).toEqual({
      ok: false,
      code: "invalid-input",
      error: "Enter a valid email address.",
      fieldErrors: { email: "Enter a valid email address." },
      hint: "Fix the field it names and call it again.",
    });
  });
});
