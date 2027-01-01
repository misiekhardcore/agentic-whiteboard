import { describe, expect, it } from "vitest";

import { refusalError } from "./refusalError";

describe("a refusal in an action", () => {
  it("throws an error naming the refusal code and sentence", () => {
    const error = refusalError({ code: "forbidden", error: "Not allowed." });

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("[forbidden] Not allowed.");
  });
});
