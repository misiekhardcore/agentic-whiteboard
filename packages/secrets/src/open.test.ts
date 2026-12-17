import { describe, expect, it } from "vitest";

import { open } from "./open";
import { seal } from "./seal";

const KEK = Buffer.alloc(32, 7);
const ORGANIZATION = "01f0f9c2-0000-4000-8000-000000000001";
const OTHER_ORGANIZATION = "01f0f9c2-0000-4000-8000-000000000002";
const PLAINTEXT = "sk-live-4f8a9c";
const FAILURE = "The encrypted key could not be opened.";

function payload(sealed: string): Buffer {
  return Buffer.from(sealed.replace(/^v1:/, ""), "base64");
}

function withChangedByte(sealed: string, index: number): string {
  const bytes = payload(sealed);
  bytes[index] = (bytes[index] ?? 0) ^ 0xff;
  return `v1:${bytes.toString("base64")}`;
}

describe("open", () => {
  it("returns the plaintext an encryption wrote", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, organizationId: ORGANIZATION });

    expect(open(sealed, { kek: KEK, organizationId: ORGANIZATION })).toBe(PLAINTEXT);
  });

  it("opens an empty plaintext", () => {
    const sealed = seal("", { kek: KEK, organizationId: ORGANIZATION });

    expect(open(sealed, { kek: KEK, organizationId: ORGANIZATION })).toBe("");
  });

  it("refuses a value encrypted for another organization", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, organizationId: ORGANIZATION });

    expect(() => open(sealed, { kek: KEK, organizationId: OTHER_ORGANIZATION })).toThrowError(
      FAILURE,
    );
  });

  it("refuses a value changed in any part", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, organizationId: ORGANIZATION });

    for (const index of [0, 12, 12 + 16]) {
      expect(() =>
        open(withChangedByte(sealed, index), { kek: KEK, organizationId: ORGANIZATION }),
      ).toThrow(FAILURE);
    }
  });

  it("refuses a value under another key", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, organizationId: ORGANIZATION });

    expect(() =>
      open(sealed, { kek: Buffer.alloc(32, 9), organizationId: ORGANIZATION }),
    ).toThrowError(FAILURE);
  });

  it("refuses a value that is not an encrypted key", () => {
    for (const value of ["sk-live-4f8a9c", "v2:AAAA", "v1:", "v1:AAAA"]) {
      expect(() => open(value, { kek: KEK, organizationId: ORGANIZATION })).toThrowError(FAILURE);
    }
  });

  it("names no plaintext or key material in its error", () => {
    const failure = (() => {
      try {
        open("v2:not-an-encrypted-key", { kek: KEK, organizationId: ORGANIZATION });
      } catch (error) {
        return error as Error;
      }

      throw new Error("open answered an unknown version prefix");
    })();

    expect(failure.message).not.toContain(PLAINTEXT);
    expect(failure.message).not.toContain(KEK.toString("base64"));
    expect(failure.message).not.toContain(KEK.toString("hex"));
    expect(failure.message).not.toContain(ORGANIZATION);
  });
});
