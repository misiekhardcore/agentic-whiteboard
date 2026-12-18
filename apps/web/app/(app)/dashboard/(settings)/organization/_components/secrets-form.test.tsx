import type { OrganizationSecretsView } from "@v2/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { SecretsForm } from "./secrets-form";

const configured: OrganizationSecretsView = {
  chat: {
    mask: "••••1234",
    provider: "openai",
    baseUrl: "https://api.openai.com/v1",
    modelName: "gpt-4.1-mini",
    configured: true,
    lastFailureReason: "model-unauthorized: invalid api key",
    lastFailedAt: "2026-12-15T09:05:00.000Z",
  },
  title: {
    mask: "••••5678",
    provider: "groq",
    baseUrl: null,
    modelName: "llama-3.3-70b-versatile",
    configured: true,
    lastFailureReason: null,
    lastFailedAt: null,
  },
};

describe("SecretsForm", () => {
  it("shows chat and title forms with every provider, mask and failure to a manager", () => {
    const markup = renderToStaticMarkup(<SecretsForm view={configured} canEdit />);

    expect(markup).toContain("Chat model");
    expect(markup).toContain("Title model");
    expect(markup).toContain('name="useCase" value="chat"');
    expect(markup).toContain('name="useCase" value="title"');
    expect(markup).toContain('id="chat-provider"');
    expect(markup).toContain('id="title-provider"');
    expect(markup).toContain('name="baseUrl"');
    expect(markup).toContain('name="modelName"');
    expect(markup).toContain('name="key"');
    for (const provider of ["openai", "openrouter", "groq", "gemini"]) {
      expect(markup).toContain(`value="${provider}"`);
    }
    expect(markup).toContain("••••1234");
    expect(markup).toContain("••••5678");
    expect(markup).toContain("model-unauthorized: invalid api key");
    expect(markup).toContain("Save chat secret");
    expect(markup).toContain("Save title secret");
  });

  it("shows a member the chat and title masks with no form", () => {
    const markup = renderToStaticMarkup(<SecretsForm view={configured} canEdit={false} />);

    expect(markup).toContain("Chat model");
    expect(markup).toContain("Title model");
    expect(markup).toContain("configured");
    expect(markup).toContain("••••1234");
    expect(markup).toContain("••••5678");
    expect(markup).not.toContain("<form");
    expect(markup).not.toContain("Save chat secret");
    expect(markup).not.toContain("Save title secret");
  });
});
