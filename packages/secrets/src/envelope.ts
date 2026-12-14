export const VERSION_PREFIX = "v1:";
export const IV_BYTES = 12;
export const TAG_BYTES = 16;

const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export type SealOptions = {
  kek: Buffer;
  accountId: string;
};

export type SealedParts = {
  iv: Buffer;
  tag: Buffer;
  ciphertext: Buffer;
};

export function parseSealedValue(sealed: string): SealedParts | null {
  if (!sealed.startsWith(VERSION_PREFIX)) return null;

  const encoded = sealed.slice(VERSION_PREFIX.length);
  if (!BASE64.test(encoded)) return null;

  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < IV_BYTES + TAG_BYTES) return null;

  return {
    iv: bytes.subarray(0, IV_BYTES),
    tag: bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES),
    ciphertext: bytes.subarray(IV_BYTES + TAG_BYTES),
  };
}
