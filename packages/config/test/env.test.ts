import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadEnvironment } from "../env/load";

const directories: string[] = [];
const original = new Map<string, string | undefined>();

function setEnvironment(name: string, value: string | undefined): void {
  if (!original.has(name)) original.set(name, process.env[name]);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function clearEnvironment(...names: string[]): void {
  for (const name of names) setEnvironment(name, undefined);
}

async function fixture(files: Record<string, string>): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "v2-env-"));
  directories.push(directory);

  for (const [name, contents] of Object.entries(files)) {
    await writeFile(join(directory, name), contents);
  }

  return directory;
}

afterEach(async () => {
  for (const [name, value] of original) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  original.clear();

  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("loadEnvironment", () => {
  it("reads .env and lets .env.local override it", async () => {
    const directory = await fixture({
      ".env": "V2_ENV_BASE=base\nV2_ENV_SHARED=base\n",
      ".env.local": "V2_ENV_SHARED=local\nV2_ENV_LOCAL=yes\n",
    });
    clearEnvironment("V2_ENV_BASE", "V2_ENV_SHARED", "V2_ENV_LOCAL");
    setEnvironment("NODE_ENV", "development");

    loadEnvironment(directory);

    expect(process.env.V2_ENV_BASE).toBe("base");
    expect(process.env.V2_ENV_SHARED).toBe("local");
    expect(process.env.V2_ENV_LOCAL).toBe("yes");
  });

  it("layers .env, .env.<NODE_ENV>, .env.local and .env.<NODE_ENV>.local", async () => {
    const directory = await fixture({
      ".env": "V2_ENV_VALUE=env\nV2_ENV_ONLY_ENV=env\n",
      ".env.production": "V2_ENV_VALUE=production\nV2_ENV_ONLY_PRODUCTION=production\n",
      ".env.local": "V2_ENV_VALUE=local\nV2_ENV_ONLY_LOCAL=local\n",
      ".env.production.local": "V2_ENV_VALUE=production-local\n",
    });
    clearEnvironment(
      "V2_ENV_VALUE",
      "V2_ENV_ONLY_ENV",
      "V2_ENV_ONLY_PRODUCTION",
      "V2_ENV_ONLY_LOCAL",
    );
    setEnvironment("NODE_ENV", "production");

    loadEnvironment(directory);

    expect(process.env.V2_ENV_VALUE).toBe("production-local");
    expect(process.env.V2_ENV_ONLY_ENV).toBe("env");
    expect(process.env.V2_ENV_ONLY_PRODUCTION).toBe("production");
    expect(process.env.V2_ENV_ONLY_LOCAL).toBe("local");
  });

  it("skips .env.local under test, as Next does", async () => {
    const directory = await fixture({
      ".env": "V2_ENV_VALUE=env\n",
      ".env.local": "V2_ENV_VALUE=local\nV2_ENV_ONLY_LOCAL=local\n",
      ".env.test": "V2_ENV_VALUE=test\n",
    });
    clearEnvironment("V2_ENV_VALUE", "V2_ENV_ONLY_LOCAL");
    setEnvironment("NODE_ENV", "test");

    loadEnvironment(directory);

    expect(process.env.V2_ENV_VALUE).toBe("test");
    expect(process.env.V2_ENV_ONLY_LOCAL).toBeUndefined();
  });

  it("keeps values the environment already exports", async () => {
    const directory = await fixture({
      ".env": "V2_ENV_VALUE=file\n",
      ".env.local": "V2_ENV_VALUE=local\n",
    });
    setEnvironment("NODE_ENV", "development");
    setEnvironment("V2_ENV_VALUE", "shell");

    loadEnvironment(directory);

    expect(process.env.V2_ENV_VALUE).toBe("shell");
  });

  it("ignores files that do not exist", async () => {
    const directory = await fixture({});
    clearEnvironment("V2_ENV_MISSING");
    setEnvironment("NODE_ENV", "production");

    expect(() => loadEnvironment(directory)).not.toThrow();
    expect(process.env.V2_ENV_MISSING).toBeUndefined();
  });
});
