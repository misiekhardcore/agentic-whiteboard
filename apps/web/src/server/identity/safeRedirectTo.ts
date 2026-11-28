/**
 * A control character is never part of a path. A browser strips tabs and
 * newlines from a URL, so "/\t/evil.example" would otherwise arrive as
 * "//evil.example" and leave the site.
 */
const CONTROL_CHARACTER = /\p{Cc}/u;

/**
 * Accepts a same-origin absolute path and nothing else, so `?redirectTo=` can
 * never bounce a person off the site after they sign in.
 */
export function safeRedirectTo(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//")) return undefined;
  if (value.includes("\\")) return undefined;
  if (CONTROL_CHARACTER.test(value)) return undefined;
  return value;
}
