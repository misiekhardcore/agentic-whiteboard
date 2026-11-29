import { existsSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import manifest from "./manifest";

describe("the web app manifest", () => {
  const webAppManifest = manifest();

  it("opens the signed-in app at the workspaces index inside the site scope", () => {
    expect(webAppManifest.start_url).toBe("/workspaces");
    expect(webAppManifest.scope).toBe("/");
    expect(webAppManifest.display).toBe("standalone");
  });

  it("names and describes the product", () => {
    expect(webAppManifest.name).toBe("Agentic Whiteboard");
    expect(webAppManifest.short_name).toBe("Agentic Whiteboard");
    expect(webAppManifest.description).toBeTruthy();
  });

  it("points every icon at a file that ships", () => {
    const icons = webAppManifest.icons ?? [];
    expect(icons.length).toBeGreaterThan(0);

    for (const icon of icons) {
      expect(icon.src?.startsWith("/"), `${icon.src} is app-relative`).toBe(true);
      expect(
        existsSync(join(process.cwd(), "public", icon.src ?? "")),
        `${icon.src} exists under public/`,
      ).toBe(true);
      expect(icon.sizes).toMatch(/^\d+x\d+$/);
    }

    expect(icons.map((icon) => icon.purpose)).toContain("maskable");
  });
});
