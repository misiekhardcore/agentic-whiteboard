import { isDocProjection } from "@v2/contracts";

export function projectionReferencesMedia(projection: unknown, mediaId: string): boolean {
  if (!isDocProjection(projection)) return false;

  return projection.blocks.some((block) => block.mediaId === mediaId);
}
