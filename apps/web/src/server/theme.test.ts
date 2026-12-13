import { describe, expect, it } from "vitest";

import { resolveTheme, THEME_COOKIE, themeClassOf, themeFromCookie } from "./theme";

describe("the theme preference", () => {
  it("reads a stored theme and falls back to system for anything else", () => {
    expect(themeFromCookie(undefined)).toBe("system");
    expect(themeFromCookie("dark")).toBe("dark");
    expect(themeFromCookie("light")).toBe("light");
    expect(themeFromCookie("sepia")).toBe("system");
  });

  it("names the cookie the server and the client share", () => {
    expect(THEME_COOKIE).toBe("theme");
  });

  it("resolves system from the operating system and keeps an explicit choice", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("applies the dark class server-side so a stored dark theme never flashes", () => {
    expect(themeClassOf("dark")).toBe("dark");
    expect(themeClassOf("light")).toBe("");
    expect(themeClassOf("system")).toBe("");
  });
});
