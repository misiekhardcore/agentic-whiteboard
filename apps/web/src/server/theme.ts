import type { Theme } from "@v2/capabilities";

export const THEME_COOKIE = "theme";
export const THEME_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export function themeFromCookie(value: string | undefined): Theme {
  return value === "light" || value === "dark" ? value : "system";
}

export function resolveTheme(theme: Theme, prefersDark: boolean): "light" | "dark" {
  if (theme === "system") return prefersDark ? "dark" : "light";
  return theme;
}

export function themeClassOf(theme: Theme): string {
  return theme === "dark" ? "dark" : "";
}

export function themeScript(): string {
  return `(function(){try{var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=([^;]*)/);var value=m?decodeURIComponent(m[1]):"system";var dark=value==="dark"||(value!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",dark);}catch(error){}})();`;
}
