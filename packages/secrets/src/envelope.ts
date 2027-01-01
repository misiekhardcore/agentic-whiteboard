export const VERSION_PREFIX = "v1:";
export const IV_BYTES = 12;
export const TAG_BYTES = 16;

export type SealOptions = {
  kek: Buffer;
  organizationId: string;
};

export function decodeEnvelope(sealed: string): Buffer | null {
  if (!sealed.startsWith(VERSION_PREFIX)) return null;
  return Buffer.from(sealed.slice(VERSION_PREFIX.length), "base64");
}
