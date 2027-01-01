import { describe, expect, it } from "vitest";

import { sharedMediaAllowed } from "./share-access";

const projection = {
  blocks: [
    {
      id: "b-1",
      kind: "mediaImage",
      level: null,
      text: "",
      updatedBy: null,
      mediaId: "media-1",
    },
  ],
};

describe("shared media access", () => {
  it("allows media referenced by the document in the same organization", () => {
    expect(
      sharedMediaAllowed({
        projection,
        mediaId: "media-1",
        workspaceOrganizationId: "org-1",
        mediaOrganizationId: "org-1",
      }),
    ).toBe(true);
  });

  it("refuses media that the document does not reference", () => {
    expect(
      sharedMediaAllowed({
        projection,
        mediaId: "media-2",
        workspaceOrganizationId: "org-1",
        mediaOrganizationId: "org-1",
      }),
    ).toBe(false);
  });

  it("refuses media from another organization", () => {
    expect(
      sharedMediaAllowed({
        projection,
        mediaId: "media-1",
        workspaceOrganizationId: "org-1",
        mediaOrganizationId: "org-2",
      }),
    ).toBe(false);
  });
});
