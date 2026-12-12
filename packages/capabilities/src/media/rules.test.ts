import { describe, expect, it } from "vitest";

import { mediaUploadRefusal, sniffedTypeOf } from "./rules";

const png = (...rest: number[]): ArrayBuffer =>
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...rest]).buffer;

const jpeg = (): ArrayBuffer => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00]).buffer;

const gif = (): ArrayBuffer => Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]).buffer;

const webp = (): ArrayBuffer =>
  Uint8Array.from([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]).buffer;

const avif = (): ArrayBuffer =>
  Uint8Array.from([
    0x00, 0x00, 0x00, 0x1c, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66, 0x00, 0x00,
  ]).buffer;

const tooManyBytes = (): ArrayBuffer => new ArrayBuffer(10 * 1024 * 1024 + 1);

describe("what an upload may store", () => {
  it("accepts each image type the editor can show, read from the bytes", () => {
    expect(mediaUploadRefusal({ declaredType: "image/png", bytes: png(1) })).toBeNull();
    expect(mediaUploadRefusal({ declaredType: "image/jpeg", bytes: jpeg() })).toBeNull();
    expect(mediaUploadRefusal({ declaredType: "image/gif", bytes: gif() })).toBeNull();
    expect(mediaUploadRefusal({ declaredType: "image/webp", bytes: webp() })).toBeNull();
    expect(mediaUploadRefusal({ declaredType: "image/avif", bytes: avif() })).toBeNull();
  });

  it("refuses a declared type outside the whitelist", () => {
    const refusal = mediaUploadRefusal({ declaredType: "image/svg+xml", bytes: png(1) });

    expect(refusal).toMatchObject({ ok: false, code: "unsupported-type" });
    expect(refusal?.error).toContain("PNG");
  });

  it("refuses bytes that disagree with the declared type", () => {
    const refusal = mediaUploadRefusal({ declaredType: "image/png", bytes: jpeg() });

    expect(refusal).toMatchObject({ ok: false, code: "unsupported-type" });
    expect(refusal?.error).toContain("image/png");
  });

  it("refuses a body of no bytes", () => {
    expect(
      mediaUploadRefusal({ declaredType: "image/png", bytes: new ArrayBuffer(0) }),
    ).toMatchObject({ ok: false, code: "invalid-input" });
  });

  it("refuses a body over the ceiling, measured on the bytes", () => {
    const refusal = mediaUploadRefusal({ declaredType: "image/png", bytes: tooManyBytes() });

    expect(refusal).toMatchObject({ ok: false, code: "too-large" });
    expect(refusal?.error).toContain("10 MB");
  });

  it("names no type for bytes it does not recognize", () => {
    expect(sniffedTypeOf(Uint8Array.from([0x3c, 0x68, 0x74, 0x6d, 0x6c]).buffer)).toBeNull();
  });
});
