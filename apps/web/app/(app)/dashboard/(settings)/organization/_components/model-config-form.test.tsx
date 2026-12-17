import type { ModelConfigView } from "@v2/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ModelConfigForm } from "./model-config-form";

const configured: ModelConfigView = {
  mask: "••••1234",
  provider: "openai",
  baseUrl: "https://api.openai.com/v1",
  modelName: "gpt-4.1-mini",
  configured: true,
  lastFailureReason: "model-unauthorized: invalid api key",
  lastFailedAt: "2026-12-15T09:05:00.000Z",
};

describe("ModelConfigForm", () => {
  it("shows the provider, base URL, model field, key field, mask and last failure to a manager", () => {
    const markup = renderToStaticMarkup(<ModelConfigForm view={configured} canEdit />);

    expect(markup).toContain('name="provider"');
    expect(markup).toContain('name="baseUrl"');
    expect(markup).toContain('name="modelName"');
    expect(markup).toContain('name="key"');
    expect(markup).toContain("••••1234");
    expect(markup).toContain("model-unauthorized: invalid api key");
    expect(markup).toContain("Save model settings");
  });

  it("shows a member the mask and configured with no form", () => {
    const markup = renderToStaticMarkup(<ModelConfigForm view={configured} canEdit={false} />);

    expect(markup).toContain("configured");
    expect(markup).toContain("••••1234");
    expect(markup).not.toContain("<form");
    expect(markup).not.toContain("Save model settings");
  });
});
