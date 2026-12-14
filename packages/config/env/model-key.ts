import type { Environment } from "./read";
import { envValue } from "./read";

const NAME = "MODEL_KEY_KEK";
const KEY_BYTES = 32;

export function modelKeyKek(env: Environment): Buffer | null {
  const encoded = envValue(env, NAME);
  if (encoded === undefined) return null;

  const key = Buffer.from(encoded, "base64");
  return key.length === KEY_BYTES ? key : null;
}
