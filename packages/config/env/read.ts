export type Environment = Record<string, string | undefined>;

export function envValue(env: Environment, name: string): string | undefined {
  const raw = env[name]?.trim();
  return raw === undefined || raw.length === 0 ? undefined : raw;
}

export function optional(env: Environment, name: string, fallback: string): string {
  return envValue(env, name) ?? fallback;
}

export function firstOf(env: Environment, names: readonly string[]): string | undefined {
  for (const name of names) {
    const found = envValue(env, name);
    if (found !== undefined) return found;
  }

  return undefined;
}

export function required(
  env: Environment,
  name: string | readonly string[],
  reason: string,
): string {
  const names: string[] =
    typeof name === "string" ? [name] : Array.from(name);

  for (const candidate of names) {
    const found = envValue(env, candidate);
    if (found !== undefined) return found;
  }

  throw new Error(`${names[0]} is required: ${reason}`);
}

export type MissingMessage = (missing: readonly string[]) => string;

const DEFAULT_MISSING_MESSAGE: MissingMessage = (missing) => `${missing.join(", ")} is required.`;

export function requiredAll<Names extends readonly string[]>(
  env: Environment,
  names: Names,
  describeMissing: MissingMessage = DEFAULT_MISSING_MESSAGE,
): Record<Names[number], string> {
  const missing = names.filter((name) => envValue(env, name) === undefined);

  if (missing.length > 0) throw new Error(describeMissing(missing));

  const found = names.map((name) => [name, envValue(env, name)]);

  return Object.fromEntries(found) as Record<Names[number], string>;
}

export type IntegerLimits = {
  min: number;
  max?: number;
};

export function integer(
  env: Environment,
  name: string,
  fallback: number,
  limits: IntegerLimits,
): number {
  const found = envValue(env, name);
  if (found === undefined) return fallback;

  const parsed = Number(found);
  const aboveMax = limits.max !== undefined && parsed > limits.max;
  const range =
    limits.max === undefined ? `at least ${limits.min}` : `from ${limits.min} to ${limits.max}`;

  if (!Number.isInteger(parsed) || parsed < limits.min || aboveMax) {
    throw new Error(`${name} must be a whole number ${range}, received "${found}".`);
  }

  return parsed;
}
