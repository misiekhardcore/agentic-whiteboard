import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChatMessage } from "./ChatMessage";

const assistant = {
  id: "assistant-elements",
  role: "assistant",
  parts: [
    {
      type: "reasoning",
      id: "reasoning-1",
      text: "I need to check the forecast before answering.",
      state: "done",
    },
    {
      type: "text",
      text: "The forecast is **clear** and warm.\n\n```ts\nconst temperature = 21;\n```",
      state: "done",
    },
    {
      type: "tool-getWeather",
      toolCallId: "call-1",
      state: "output-available",
      input: { location: "Kraków" },
      output: { temperatureC: 21, summary: "Clear" },
    },
  ],
};

function markup(): string {
  return renderToStaticMarkup(<ChatMessage message={assistant as never} />);
}

describe("a chat message rendered with the AI Elements components", () => {
  it("renders reasoning, the streamed response and the tool row", () => {
    const html = markup();

    expect(html).toContain('data-slot="reasoning"');
    expect(html).toContain('data-slot="response"');
    expect(html).toContain('data-slot="tool"');
    expect(html).toContain("Thought");
  });

  it("renders the response markdown with the house strong and code block", () => {
    const html = markup();

    expect(html).toContain("<strong>clear</strong>");
    expect(html).toContain('data-slot="code-block"');
    expect(html).toContain("const temperature = 21;");
  });

  it("names the tool call in the transcript", () => {
    const html = markup();

    expect(html).toContain("getWeather");
    expect(html).toContain('data-state="output-available"');
  });
});
