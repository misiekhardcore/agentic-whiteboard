import { projectionReferencesMedia } from "./references";

export function sharedMediaAllowed(input: {
  projection: unknown;
  mediaId: string;
  workspaceOrganizationId: string;
  mediaOrganizationId: string;
}): boolean {
  return (
    input.workspaceOrganizationId === input.mediaOrganizationId &&
    projectionReferencesMedia(input.projection, input.mediaId)
  );
}
