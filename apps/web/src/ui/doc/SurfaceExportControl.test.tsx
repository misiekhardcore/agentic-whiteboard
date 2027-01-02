import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SurfaceExportControl } from "./SurfaceExportControl";

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const handlers = {
  onExport: () => {},
  onCancel: () => {},
};

describe("the surface export control", () => {
  it("gives the document its own menu, separate from the canvas", () => {
    const markup = renderToStaticMarkup(
      <SurfaceExportControl surface="document" state={{ kind: "idle" }} {...handlers} />,
    );

    expect(markup).toContain('aria-label="Document menu"');
    expect(markup).not.toContain("Canvas menu");
  });

  it("gives the canvas its own menu, separate from the document", () => {
    const markup = renderToStaticMarkup(
      <SurfaceExportControl surface="canvas" state={{ kind: "idle" }} {...handlers} />,
    );

    expect(markup).toContain('aria-label="Canvas menu"');
    expect(markup).not.toContain("Document menu");
  });

  it("shows progress and a cancel action while the document render runs", () => {
    const markup = renderToStaticMarkup(
      <SurfaceExportControl surface="document" state={{ kind: "exporting" }} {...handlers} />,
    );
    const text = textOf(markup);

    expect(markup).toContain('role="status"');
    expect(text).toContain("Rendering PDF");
    expect(text).toContain("Cancel");
    expect(markup).not.toContain('aria-label="Document menu"');
  });

  it("names SVG progress for the canvas", () => {
    const markup = renderToStaticMarkup(
      <SurfaceExportControl surface="canvas" state={{ kind: "exporting" }} {...handlers} />,
    );
    const text = textOf(markup);

    expect(markup).toContain('role="status"');
    expect(text).toContain("Rendering SVG");
    expect(text).toContain("Cancel");
  });

  it("renders a refusal inline where the menu was, with the upgrade path", () => {
    const message = "PDF export is not included in the Free plan. Upgrade to Pro to export PDFs.";
    const markup = renderToStaticMarkup(
      <SurfaceExportControl
        surface="document"
        state={{ kind: "refused", message }}
        {...handlers}
      />,
    );
    const text = textOf(markup);

    expect(text).toContain("Upgrade to Pro");
    expect(markup).toContain('href="/dashboard/billing"');
    expect(text).toContain("Open Billing");
    expect(markup).not.toContain('aria-label="Document menu"');
    expect(markup).toContain('role="alert"');
  });

  it("shows a failed render inline with a retry", () => {
    const markup = renderToStaticMarkup(
      <SurfaceExportControl
        surface="canvas"
        state={{ kind: "failed", message: "The canvas is unavailable right now." }}
        {...handlers}
      />,
    );
    const text = textOf(markup);

    expect(text).toContain("The canvas is unavailable right now.");
    expect(text).toContain("Try again");
  });
});
