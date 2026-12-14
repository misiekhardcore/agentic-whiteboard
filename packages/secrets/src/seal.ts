import { createCipheriv, randomBytes } from "node:crypto";

import type { SealOptions } from "./envelope";
import { IV_BYTES, TAG_BYTES, VERSION_PREFIX } from "./envelope";

export function seal(plaintext: string, options: SealOptions): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", options.kek, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(options.accountId, "utf8"));

  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${VERSION_PREFIX}${Buffer.concat([iv, tag, ciphertext]).toString("base64")}`;
}
