import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ConfirmAction } from "./ConfirmAction";

const question = {
  title: "Delete “Launch plan”?",
  description: "This removes its transcript too. This cannot be undone.",
  confirmLabel: "Delete",
  onConfirm: () => {},
};

describe("ConfirmAction", () => {
  it("shows only the trigger until a person starts the question", () => {
    const markup = renderToStaticMarkup(<ConfirmAction {...question} triggerLabel="Delete chat" />);

    expect(markup).toContain("Delete chat");
    expect(markup).not.toContain("cannot be undone");
  });

  it("renders no trigger when a menu decides when the question opens", () => {
    const markup = renderToStaticMarkup(<ConfirmAction {...question} showTrigger={false} />);

    expect(markup).toBe("");
  });
});
