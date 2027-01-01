import { join, relative } from "node:path";

import {
  declaredPackages,
  importsIn,
  listFiles,
  loadPackages,
  matchesPackage,
  readText,
  repoRoot,
  SOURCE_EXTENSIONS,
  SQL_STATEMENT,
} from "@v2/config/workspace";
import { describe, expect, it } from "vitest";

const DB_CLIENTS = [
  "pg",
  "pg-native",
  "postgres",
  "drizzle-orm",
  "drizzle-kit",
  "@electric-sql/pglite",
  "mysql2",
  "better-sqlite3",
];

describe("the database boundary", () => {
  it("allows a database client in the database package only", async () => {
    const packages = await loadPackages();

    for (const pkg of packages) {
      if (pkg.name === "@v2/db") continue;

      const offending = declaredPackages(pkg.manifest).filter((name) =>
        matchesPackage(name, DB_CLIENTS),
      );
      expect(offending, `${pkg.name} declares a database client`).toEqual([]);

      for (const file of await listFiles(pkg.directory)) {
        if (!SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
        const source = await readText(file);

        for (const specifier of importsIn(source)) {
          expect(
            matchesPackage(specifier, DB_CLIENTS),
            `${relative(repoRoot, file)} imports ${specifier}`,
          ).toBe(false);
        }
      }
    }
  });

  it("keeps document snapshot writes in the document room owner", async () => {
    const packages = await loadPackages();

    for (const pkg of packages) {
      if (pkg.name === "@v2/db" || pkg.name === "@v2/collab") continue;

      for (const file of await listFiles(pkg.directory)) {
        if (!SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;
        const source = await readText(file);

        for (const specifier of importsIn(source)) {
          expect(
            matchesPackage(specifier, ["@v2/db/doc-room"]),
            `${relative(repoRoot, file)} imports the document body store`,
          ).toBe(false);
        }
      }
    }
  });

  it("keeps DDL and SQL inside the database package", async () => {
    const database = (await loadPackages()).find((pkg) => pkg.name === "@v2/db");
    if (database === undefined) throw new Error("The database package is missing");

    for (const pkg of await loadPackages()) {
      if (pkg.name === database.name) continue;

      for (const file of await listFiles(pkg.directory)) {
        if (file.endsWith(".sql")) {
          throw new Error(`${relative(repoRoot, file)} contains SQL outside the database package`);
        }
        if (!SOURCE_EXTENSIONS.some((extension) => file.endsWith(extension))) continue;

        const source = await readText(file);
        expect(SQL_STATEMENT.test(source), `${relative(repoRoot, file)} contains DDL`).toBe(false);
      }
    }
  });

  it("holds the store the migrations build in the database package", async () => {
    const database = (await loadPackages()).find((pkg) => pkg.name === "@v2/db");
    if (database === undefined) throw new Error("The database package is missing");

    expect(await readText(join(database.directory, "src/test-support/database.ts"))).toContain(
      "DATABASE_URL",
    );
  });
});
