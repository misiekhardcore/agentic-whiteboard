import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { PLANS } from "@v2/capabilities";
import { describe, expect, it } from "vitest";

/**
 * The fail-if-hard-coded gate the billing ticket asks for. A price, a credit
 * count or an included seat count written into the Billing section would let
 * the catalog and the page disagree; this walks the real page files and fails
 * on any number the catalog already defines.
 */
const BILLING_PAGES = join(import.meta.dirname, "../../../app/(app)/dashboard/(settings)/billing");

function pageFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) return pageFiles(path);
    return entry.endsWith(".tsx") ? [path] : [];
  });
}

/** Markup classes and imports are not copy; strip them before looking for numbers. */
function copyOf(source: string): string {
  return source
    .replace(/className=(?:"[^"]*"|'[^']*'|\{`[^`]*`\})/g, "")
    .replace(/import[\s\S]*?from\s+["'][^"']+["'];?/g, "");
}

function catalogNumbers(): string[] {
  const values = new Set<string>();

  for (const plan of PLANS) {
    for (const value of [plan.priceMonthlyCents / 100, plan.creditsPerMonth, plan.seatsIncluded]) {
      if (value > 1) {
        values.add(String(value));
        values.add(new Intl.NumberFormat("en-US").format(value));
      }
    }
  }

  return [...values];
}

describe("the Billing section", () => {
  it("hard-codes no price, credit count or seat count the plan catalog defines", () => {
    const numbers = catalogNumbers();
    const offenders: string[] = [];

    for (const file of pageFiles(BILLING_PAGES)) {
      const copy = copyOf(readFileSync(file, "utf8"));

      for (const number of numbers) {
        if (new RegExp(`\\b${number}\\b`).test(copy)) {
          offenders.push(`${relative(BILLING_PAGES, file)} writes ${number}`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});
