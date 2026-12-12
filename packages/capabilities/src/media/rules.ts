import {
  ALLOWED_MEDIA_TYPES,
  MAX_MEDIA_BYTES,
  MEDIA_SIZE_LIMIT_LABEL,
  MediaStorageError,
} from "@v2/contracts";
import type { Refusal } from "@v2/contracts";

import { refusal } from "../result";

const TYPE_LIST = "PNG, JPEG, GIF, WebP or AVIF";

const SIGNATURES: readonly { type: string; bytes: readonly number[] }[] = [
  { type: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { type: "image/jpeg", bytes: [0xff, 0xd8, 0xff] },
  { type: "image/gif", bytes: [0x47, 0x49, 0x46, 0x38] },
];

function asciiAt(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;

  return [...text].every((character, index) => bytes[offset + index] === character.charCodeAt(0));
}

function startsWith(bytes: Uint8Array, signature: readonly number[]): boolean {
  if (bytes.length < signature.length) return false;

  return signature.every((byte, index) => bytes[index] === byte);
}

export function sniffedTypeOf(body: ArrayBuffer): string | null {
  const bytes = new Uint8Array(body);

  for (const signature of SIGNATURES) {
    if (startsWith(bytes, signature.bytes)) return signature.type;
  }

  if (asciiAt(bytes, 0, "RIFF") && asciiAt(bytes, 8, "WEBP")) return "image/webp";

  if (asciiAt(bytes, 4, "ftyp") && (asciiAt(bytes, 8, "avif") || asciiAt(bytes, 8, "avis"))) {
    return "image/avif";
  }

  return null;
}

export function mediaUploadRefusal({
  declaredType,
  bytes,
}: {
  declaredType: string;
  bytes: ArrayBuffer;
}): Refusal | null {
  if (!(ALLOWED_MEDIA_TYPES as readonly string[]).includes(declaredType)) {
    return refusal("unsupported-type", `Attach an image the editor can show: ${TYPE_LIST}.`);
  }

  if (bytes.byteLength === 0) {
    return refusal("invalid-input", "That file is empty.");
  }

  if (bytes.byteLength > MAX_MEDIA_BYTES) {
    return refusal("too-large", `That image is larger than ${MEDIA_SIZE_LIMIT_LABEL}.`);
  }

  if (sniffedTypeOf(bytes) !== declaredType) {
    return refusal(
      "unsupported-type",
      `The bytes of that file are not a ${declaredType} image, so it was not stored.`,
    );
  }

  return null;
}

export function mediaStorageRefusal(error: unknown): Refusal {
  if (error instanceof MediaStorageError) {
    return refusal("unavailable", error.message);
  }

  return refusal("unavailable", "The image could not be stored right now.");
}
