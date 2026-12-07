import { guidanceRecords } from "@v2/capabilities";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { StepsCard } from "./StepsCard";

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

describe("a steps card", () => {
  it("prints each record's route, button and every step", () => {
    for (const { name, record } of guidanceRecords()) {
      const markup = renderToStaticMarkup(<StepsCard record={record} />);
      const text = textOf(markup);

      expect(markup, name).toContain(`href="${record.route}"`);
      expect(text, name).toContain(record.action);

      for (const step of record.steps) {
        expect(text, `${name}: ${step.page}`).toContain(step.page);
        expect(text, `${name}: ${step.control}`).toContain(step.control);
        expect(text, `${name}: ${step.outcome}`).toContain(step.outcome);
      }
    }
  });

  it("prints the family's reason, never a reason of its own", () => {
    const [first] = guidanceRecords();
    if (first === undefined) throw new Error("expected a guidance record");

    const text = textOf(renderToStaticMarkup(<StepsCard record={first.record} />));

    expect(text).not.toContain("an approval cannot");
    expect(text.length).toBeGreaterThan(first.record.action.length);
  });
});
