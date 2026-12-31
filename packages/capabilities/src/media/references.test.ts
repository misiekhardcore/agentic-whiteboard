import { describe, expect, it } from "vitest";

import { projectionReferencesMedia } from "./references";

const projection = {
  blocks: [
    {
      id: "b-1",
      kind: "paragraph",
      level: null,
      text: "Brief",
      updatedBy: null,
      mediaId: null,
    },
    {
      id: "b-2",
      kind: "mediaImage",
      level: null,
      text: "",
      updatedBy: null,
      mediaId: "media-1",
    },
  ],
};

describe("share-scoped media references", () => {
  it("accepts a media id referenced by a block of the document", () => {
    expect(projectionReferencesMedia(projection, "media-1")).toBe(true);
  });

  it("refuses another media id in the same account", () => {
    expect(projectionReferencesMedia(projection, "media-2")).toBe(false);
  });

  it("refuses content that is not a document projection", () => {
    expect(projectionReferencesMedia({ shapes: [] }, "media-1")).toBe(false);
    expect(projectionReferencesMedia(null, "media-1")).toBe(false);
  });
});
