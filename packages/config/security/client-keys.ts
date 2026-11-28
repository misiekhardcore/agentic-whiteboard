/**
 * Two authorization mechanisms meet in this workspace, and only one of them is
 * safe in a browser: Better Auth sessions, which the app checks per request,
 * and the stack's keys, which authorize REST, Storage and Realtime.
 *
 * The server-side stack key bypasses row-level security, so it must never reach
 * a client component or a client bundle. This module answers whether one did,
 * and `check-client-keys.ts` fails the gate when the answer is yes.
 */

export type ClientKeyInput = {
  modules?: Array<{ path: string; text: string }>;
  bundles?: Array<{ path: string; text: string }>;
  secrets?: string[];
};

/**
 * Variables a client module may not even name. The four legacy names stay on
 * the list as a regression guard: they are gone from the stack, and a client
 * module naming one means an old value crept back into the build.
 */
export const SERVER_ONLY_VARIABLES = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_JWT_PRIVATE_KEY",
  "JWT_SECRET",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SERVICE_ROLE_KEY",
];

/**
 * A directive after the comments a file may open with, as Next reads it.
 * A string that merely contains the words is not one.
 */
const CLIENT_DIRECTIVE = /^(?:\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*["']use client["']/;

const PASTED_KEY = /\bsb_secret_[A-Za-z0-9_-]{6,}/;
const PASTED_PRIVATE_KEY = /"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/;

export function isClientModule(text: string): boolean {
  return CLIENT_DIRECTIVE.test(text);
}

/** One sentence per leak, naming the file. */
export function findServerKeyLeaks({
  modules = [],
  bundles = [],
  secrets = [],
}: ClientKeyInput = {}): string[] {
  const leaks: string[] = [];

  for (const module of modules) {
    if (!isClientModule(module.text)) continue;

    for (const name of SERVER_ONLY_VARIABLES) {
      if (new RegExp(`\\b${name}\\b`).test(module.text)) {
        leaks.push(`${module.path} is a client module but names ${name}`);
      }
    }

    if (PASTED_KEY.test(module.text)) {
      leaks.push(`${module.path} is a client module with a secret key pasted into it`);
    }

    if (PASTED_PRIVATE_KEY.test(module.text)) {
      leaks.push(`${module.path} is a client module with a JWT private key pasted into it`);
    }
  }

  for (const bundle of bundles) {
    for (const secret of secrets) {
      // Short values (a placeholder, an empty string) would match anything.
      if (secret.length < 8) continue;

      if (bundle.text.includes(secret)) {
        leaks.push(`${bundle.path} ships a server-only secret to the browser`);
        break;
      }
    }
  }

  return leaks;
}
