import { createDecipheriv } from "node:crypto";

import type { SealOptions } from "./envelope";
import { decodeEnvelope, IV_BYTES, TAG_BYTES } from "./envelope";

const OPEN_FAILURE = "The encrypted key could not be opened.";

export class SealedKeyError extends Error {
  constructor() {
    super(OPEN_FAILURE);
    this.name = "SealedKeyError";
  }
}

export function open(sealed: string, options: SealOptions): string {
  const bytes = decodeEnvelope(sealed);
  if (bytes === null) throw new SealedKeyError();

  try {
    const decipher = createDecipheriv("aes-256-gcm", options.kek, bytes.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(options.organizationId, "utf8"));
    decipher.setAuthTag(bytes.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));

    return Buffer.concat([
      decipher.update(bytes.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new SealedKeyError();
  }
}
