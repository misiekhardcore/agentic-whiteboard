import { describe, expect, it } from "vitest";

import { shareMediaUrl } from "./share-media";

describe("share media URLs", () => {
  it("routes a workspace media URL through the share token", () => {
    expect(shareMediaUrl("tok/en", "/api/media/media-1")).toBe("/api/share/tok%2Fen/media/media-1");
  });

  it("leaves other URLs untouched", () => {
    expect(shareMediaUrl("tok", "https://example.com/image.png")).toBe(
      "https://example.com/image.png",
    );
    expect(shareMediaUrl("tok", "/api/media/")).toBe("/api/media/");
  });
});
