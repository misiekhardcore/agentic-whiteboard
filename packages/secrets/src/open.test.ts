import { describe, expect, it } from "vitest";

import { open } from "./open";
import { seal } from "./seal";

const KEK = Buffer.alloc(32, 7);
const ACCOUNT = "01f0f9c2-0000-4000-8000-000000000001";
const OTHER_ACCOUNT = "01f0f9c2-0000-4000-8000-000000000002";
const PLAINTEXT = "sk-live-4f8a9c";

function payload(sealed: string): Buffer {
  return Buffer.from(sealed.replace(/^v1:/, ""), "base64");
}

function sealedPayload(sealed: string, bytes: Buffer): string {
  return `v1:${bytes.toString("base64")}`;
}

function changeByte(sealed: string, index: number): string {
  const bytes = Buffer.from(payload(sealed));
  bytes[index] = (bytes[index] ?? 0) ^ 0xff;
  return sealedPayload(sealed, bytes);
}

describe("open", () => {
  it("returns the plaintext a seal wrote", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, accountId: ACCOUNT });

    expect(open(sealed, { kek: KEK, accountId: ACCOUNT })).toBe(PLAINTEXT);
  });

  it("opens an empty plaintext", () => {
    const sealed = seal("", { kek: KEK, accountId: ACCOUNT });

    expect(open(sealed, { kek: KEK, accountId: ACCOUNT })).toBe("");
  });

  it("refuses a value sealed for another account", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, accountId: ACCOUNT });

    expect(() => open(sealed, { kek: KEK, accountId: OTHER_ACCOUNT })).toThrowError(
      "The sealed value could not be opened.",
    );
  });

  it("refuses a changed ciphertext", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, accountId: ACCOUNT });

    expect(() => open(changeByte(sealed, 12 + 16), { kek: KEK, accountId: ACCOUNT })).toThrow();
  });

  it("refuses a changed tag", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, accountId: ACCOUNT });

    expect(() => open(changeByte(sealed, 12), { kek: KEK, accountId: ACCOUNT })).toThrow();
  });

  it("refuses a changed iv", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, accountId: ACCOUNT });

    expect(() => open(changeByte(sealed, 0), { kek: KEK, accountId: ACCOUNT })).toThrow();
  });

  it("refuses an unknown version prefix", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, accountId: ACCOUNT });

    expect(() =>
      open(sealed.replace(/^v1:/, "v2:"), { kek: KEK, accountId: ACCOUNT }),
    ).toThrowError("The sealed value could not be opened.");
    expect(() => open("sk-live-4f8a9c", { kek: KEK, accountId: ACCOUNT })).toThrowError(
      "The sealed value could not be opened.",
    );
  });

  it("refuses a value with no room for an iv and a tag", () => {
    expect(() =>
      open(sealedPayload("v1:", Buffer.alloc(27, 1)), { kek: KEK, accountId: ACCOUNT }),
    ).toThrowError("The sealed value could not be opened.");
  });

  it("refuses a value under another key", () => {
    const sealed = seal(PLAINTEXT, { kek: KEK, accountId: ACCOUNT });

    expect(() => open(sealed, { kek: Buffer.alloc(32, 9), accountId: ACCOUNT })).toThrowError(
      "The sealed value could not be opened.",
    );
  });

  it("names no plaintext or key material in its error", () => {
    const failure = (() => {
      try {
        open("v2:not-a-sealed-value", { kek: KEK, accountId: ACCOUNT });
      } catch (error) {
        return error as Error;
      }

      throw new Error("open answered an unknown version prefix");
    })();

    expect(failure.message).not.toContain(PLAINTEXT);
    expect(failure.message).not.toContain(KEK.toString("base64"));
    expect(failure.message).not.toContain(KEK.toString("hex"));
    expect(failure.message).not.toContain(ACCOUNT);
  });
});
