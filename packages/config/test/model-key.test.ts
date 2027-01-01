import { describe, expect, it } from "vitest";

import { modelKeyKek } from "../env/model-key";

const KEY_BASE64 = "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";
const KEY_HEX = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f";

describe("modelKeyKek", () => {
  it("reads a 32-byte base64 key", () => {
    const kek = modelKeyKek({ MODEL_KEY_KEK: KEY_BASE64 });

    expect(kek).toEqual(Buffer.from(KEY_HEX, "hex"));
    expect(kek).toHaveLength(32);
  });

  it("returns null when the value is unset or blank", () => {
    expect(modelKeyKek({})).toBeNull();
    expect(modelKeyKek({ MODEL_KEY_KEK: "  " })).toBeNull();
  });

  it("returns null when the value is not base64", () => {
    expect(modelKeyKek({ MODEL_KEY_KEK: "not base64!" })).toBeNull();
    expect(modelKeyKek({ MODEL_KEY_KEK: "AAAAA" })).toBeNull();
  });

  it("returns null when the value is not 32 bytes", () => {
    expect(modelKeyKek({ MODEL_KEY_KEK: Buffer.alloc(31, 1).toString("base64") })).toBeNull();
    expect(modelKeyKek({ MODEL_KEY_KEK: Buffer.alloc(33, 1).toString("base64") })).toBeNull();
  });
});
