import { describe, expect, it } from "vitest";

import { authorizeServiceRequest, bearerHeader } from "./service-secret";

const secret = "development-only-agent-secret";

describe("a service-to-service request", () => {
  it("accepts the one shared secret as a bearer credential", () => {
    expect(authorizeServiceRequest({ authorization: bearerHeader(secret), secret })).toBe(true);
  });

  it("refuses a missing, malformed or different credential", () => {
    expect(authorizeServiceRequest({ authorization: null, secret })).toBe(false);
    expect(authorizeServiceRequest({ authorization: "", secret })).toBe(false);
    expect(authorizeServiceRequest({ authorization: secret, secret })).toBe(false);
    expect(authorizeServiceRequest({ authorization: "Basic secret", secret })).toBe(false);
    expect(authorizeServiceRequest({ authorization: bearerHeader("another-secret"), secret })).toBe(
      false,
    );
  });

  it("refuses every caller when the service holds no secret", () => {
    expect(authorizeServiceRequest({ authorization: bearerHeader("anything"), secret: "" })).toBe(
      false,
    );
  });
});
