import { expect, type Page, test } from "@playwright/test";

import { signUp } from "./support";

type FakePhrase = { transcript: string; isFinal: boolean };

type DictationScope = {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
  __dictation?: {
    onresult: ((event: SpeechRecognitionEvent) => void) | null;
    onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  };
  __emitDictation?: (resultIndex: number, phrases: FakePhrase[]) => void;
  __failDictation?: (error: string) => void;
};

async function installFakeRecognition(page: Page) {
  await page.addInitScript(() => {
    const scope = window as unknown as DictationScope;

    class FakeSpeechRecognition {
      lang = "";
      continuous = false;
      interimResults = false;
      maxAlternatives = 1;
      unspokenPunctuation = false;
      onstart: (() => void) | null = null;
      onend: (() => void) | null = null;
      onresult: ((event: SpeechRecognitionEvent) => void) | null = null;
      onerror: ((event: SpeechRecognitionErrorEvent) => void) | null = null;

      start() {
        scope.__dictation = this;
        this.onstart?.();
      }

      stop() {
        this.onend?.();
      }

      abort() {
        this.onend?.();
      }
    }

    scope.SpeechRecognition = FakeSpeechRecognition as unknown as SpeechRecognitionConstructor;

    scope.__emitDictation = (resultIndex, phrases) => {
      const results = phrases.map((phrase) => ({
        0: { transcript: phrase.transcript, confidence: 1 },
        length: 1,
        isFinal: phrase.isFinal,
      }));

      scope.__dictation?.onresult?.({
        resultIndex,
        results,
      } as unknown as SpeechRecognitionEvent);
    };

    scope.__failDictation = (error) => {
      const recognition = scope.__dictation;
      recognition?.onerror?.({ error, message: error } as SpeechRecognitionErrorEvent);
    };
  });
}

async function dictate(page: Page, resultIndex: number, phrases: FakePhrase[]) {
  await page.evaluate(
    ({ resultIndex: index, phrases: emitted }) => {
      (window as unknown as DictationScope).__emitDictation?.(index, emitted);
    },
    { resultIndex, phrases },
  );
}

async function failDictation(page: Page, error: string) {
  await page.evaluate((code) => {
    (window as unknown as DictationScope).__failDictation?.(code);
  }, error);
}

test("dictation is spliced in at the caret and stays editable", async ({ page }) => {
  await installFakeRecognition(page);
  await signUp(page, "Dictation Tester");

  const composer = page.getByRole("textbox", { name: "Message the agent" });
  const startMic = page.getByRole("button", { name: "Start dictation" });
  const stopMic = page.getByRole("button", { name: "Stop dictation" });

  await composer.fill("Design the API");
  await composer.evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(7, 7));

  await startMic.click();
  await expect(stopMic).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/Listening… speak your prompt/)).toBeVisible();

  await dictate(page, 0, [{ transcript: "a REST", isFinal: false }]);
  await expect(composer).toHaveValue("Design a REST the API");

  await dictate(page, 0, [{ transcript: "a REST", isFinal: true }]);
  await dictate(page, 1, [
    { transcript: "a REST", isFinal: true },
    { transcript: "for the schema", isFinal: false },
  ]);
  await expect(composer).toHaveValue("Design a REST for the schema the API");

  await stopMic.click();
  await expect(startMic).toHaveAttribute("aria-pressed", "false");
  await expect(composer).toHaveValue("Design a REST for the schema the API");
  await expect(page.getByText(/Stub agent:/)).toHaveCount(0);

  const caret = await composer.evaluate((field: HTMLTextAreaElement) => field.selectionStart);
  expect(caret).toBe("Design a REST for the schema".length);

  await composer.press("Enter");
  await expect(page.getByTestId("chat-panel")).toContainText(
    "Stub agent: Design a REST for the schema the API",
  );
  await expect(composer).toHaveValue("");
});

test("Enter during a session stops dictation and sends what was heard", async ({ page }) => {
  await installFakeRecognition(page);
  await signUp(page, "Dictation Send Tester");

  const composer = page.getByRole("textbox", { name: "Message the agent" });
  const startMic = page.getByRole("button", { name: "Start dictation" });

  await composer.fill("Design");
  await startMic.click();
  await dictate(page, 0, [{ transcript: "the API", isFinal: false }]);
  await expect(composer).toHaveValue("Design the API");

  await composer.press("Enter");
  await expect(page.getByTestId("chat-panel")).toContainText("Stub agent: Design the API");
  await expect(startMic).toHaveAttribute("aria-pressed", "false");
  await expect(composer).toHaveValue("");
});

test("dictation errors explain themselves and the next session clears the error", async ({
  page,
}) => {
  await installFakeRecognition(page);
  await signUp(page, "Dictation Error Tester");

  const startMic = page.getByRole("button", { name: "Start dictation" });

  await startMic.click();
  await failDictation(page, "not-allowed");
  await expect(
    page.getByText(
      "Microphone access is blocked. Allow the microphone in your browser to dictate.",
    ),
  ).toBeVisible();

  await startMic.click();
  await expect(
    page.getByText(
      "Microphone access is blocked. Allow the microphone in your browser to dictate.",
    ),
  ).toHaveCount(0);
  await expect(page.getByText(/Listening… speak your prompt/)).toBeVisible();

  await failDictation(page, "aborted");
  await expect(page.getByText("Shift + Enter for a new line")).toBeVisible();
});

test("a browser without the Web Speech API hides the microphone and says why", async ({ page }) => {
  await page.addInitScript(() => {
    const scope = window as unknown as DictationScope;
    delete scope.SpeechRecognition;
    delete scope.webkitSpeechRecognition;
  });

  await signUp(page, "Dictation Unsupported Tester");

  await expect(page.getByRole("button", { name: "Start dictation" })).toHaveCount(0);
  await expect(
    page.getByText("Voice input needs a browser with speech recognition, such as Chrome or Safari"),
  ).toBeVisible();
});
