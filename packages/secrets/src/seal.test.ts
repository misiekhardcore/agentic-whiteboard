import { describe, expect, it } from "vitest";

import { seal } from "./seal";

const KEK = Buffer.alloc(32, 7);
const ORGANIZATION = "01f0f9c2-0000-4000-8000-000000000001";

function payload(sealed: string): Buffer {
  return Buffer.from(sealed.replace(/^v1:/, ""), "base64");
}

describe("seal", () => {
  it("returns the version prefix and the iv, tag and ciphertext in one base64 value", () => {
    const sealed = seal("sk-live-4f8a9c", { kek: KEK, organizationId: ORGANIZATION });

    expect(sealed.startsWith("v1:")).toBe(true);
    expect(payload(sealed)).toHaveLength(12 + 16 + "sk-live-4f8a9c".length);
  });

  it("does not leave the plaintext in the value", () => {
    const plaintext = "sk-live-4f8a9c";
    const sealed = seal(plaintext, { kek: KEK, organizationId: ORGANIZATION });

    expect(
      payload(sealed)
        .subarray(12 + 16)
        .toString("utf8"),
    ).not.toBe(plaintext);
    expect(Buffer.from(sealed, "base64").includes(Buffer.from(plaintext))).toBe(false);
  });

  it("seals the same plaintext differently each time", () => {
    const first = seal("same-key", { kek: KEK, organizationId: ORGANIZATION });
    const second = seal("same-key", { kek: KEK, organizationId: ORGANIZATION });

    expect(first).not.toBe(second);
  });
});
