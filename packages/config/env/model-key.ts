import type { Environment } from "./read";
import { envValue } from "./read";

const NAME = "MODEL_KEY_KEK";
const KEY_BYTES = 32;
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function modelKeyKek(env: Environment): Buffer | null {
  const encoded = envValue(env, NAME);

  if (encoded === undefined || !BASE64.test(encoded)) return null;

  const key = Buffer.from(encoded, "base64");
  return key.length === KEY_BYTES ? key : null;
}
