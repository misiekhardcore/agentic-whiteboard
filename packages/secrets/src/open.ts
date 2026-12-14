import { createDecipheriv } from "node:crypto";

import type { SealOptions } from "./envelope";
import { parseSealedValue, TAG_BYTES } from "./envelope";

const OPEN_FAILURE = "The sealed value could not be opened.";

export class SealedKeyError extends Error {
  constructor() {
    super(OPEN_FAILURE);
    this.name = "SealedKeyError";
  }
}

export function open(sealed: string, options: SealOptions): string {
  const parts = parseSealedValue(sealed);
  if (parts === null) throw new SealedKeyError();

  try {
    const decipher = createDecipheriv("aes-256-gcm", options.kek, parts.iv, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(options.accountId, "utf8"));
    decipher.setAuthTag(parts.tag);

    return Buffer.concat([decipher.update(parts.ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new SealedKeyError();
  }
}
