export type ClientKeyInput = {
  modules?: Array<{ path: string; text: string }>;
  bundles?: Array<{ path: string; text: string }>;
  secrets?: string[];
};

export const SERVER_ONLY_VARIABLES = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_JWT_PRIVATE_KEY",
];

const CLIENT_DIRECTIVE = /^(?:\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)\s*)*["']use client["']/;

const PASTED_KEY = /\bsb_secret_[A-Za-z0-9_-]{6,}/;
const PASTED_PRIVATE_KEY = /"d"\s*:\s*"[A-Za-z0-9_-]{20,}"/;

export function isClientModule(text: string): boolean {
  return CLIENT_DIRECTIVE.test(text);
}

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
      if (secret.length < 8) continue;

      if (bundle.text.includes(secret)) {
        leaks.push(`${bundle.path} ships a server-only secret to the browser`);
        break;
      }
    }
  }

  return leaks;
}
