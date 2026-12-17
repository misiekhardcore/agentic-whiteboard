import type { Refusal } from "@v2/contracts";

import type { CapabilityContext } from "../context";
import { refusal } from "../result";

import { mediaStorageRefusal } from "./rules";

const IMAGE_PATH = "/api/media/";

export function storedImageUrl(id: string): string {
  return `${IMAGE_PATH}${id}`;
}

export function storedImageId(value: string | null): string | null {
  if (value === null || !value.startsWith(IMAGE_PATH)) return null;

  return value.slice(IMAGE_PATH.length);
}

export async function storeImage(
  context: CapabilityContext,
  input: {
    organizationId: string;
    uploadedByUserId: string;
    contentType: string;
    bytes: ArrayBuffer;
  },
): Promise<{ ok: true; url: string } | Refusal> {
  if (context.media === undefined || context.mediaRows === undefined) {
    return refusal("unavailable", "This deployment does not store media.");
  }

  const id = crypto.randomUUID();
  const contentType = input.contentType;

  try {
    await context.media.put({ key: id, body: input.bytes, contentType });
  } catch (error) {
    return mediaStorageRefusal(error);
  }

  try {
    await context.mediaRows.insert({
      id,
      uploadedByUserId: input.uploadedByUserId,
      organizationId: input.organizationId,
      contentType,
      byteSize: input.bytes.byteLength,
      storageKey: id,
    });
  } catch {
    await context.media.remove(id).catch(() => undefined);
    return refusal("unavailable", "The picture could not be saved. Nothing was stored; try again.");
  }

  return { ok: true, url: storedImageUrl(id) };
}

export async function removeImage(context: CapabilityContext, value: string | null): Promise<void> {
  const id = storedImageId(value);
  if (id === null || context.media === undefined || context.mediaRows === undefined) return;

  const row = await context.mediaRows.findById(id);
  if (row === null) return;

  await context.media.remove(row.storageKey).catch(() => undefined);
  await context.mediaRows.remove(row.id);
}
