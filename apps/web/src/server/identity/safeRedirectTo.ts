const CONTROL_CHARACTER = /\p{Cc}/u;

export function safeRedirectTo(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  if (!value.startsWith("/") || value.startsWith("//")) return undefined;
  if (value.includes("\\")) return undefined;
  if (CONTROL_CHARACTER.test(value)) return undefined;
  return value;
}
