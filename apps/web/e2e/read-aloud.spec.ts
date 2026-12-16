import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { signUp } from "./support";

type FakeVoice = { name: string; lang: string; default: boolean };

type SpokenUtterance = { text: string; voice: string | null; at: number };

type SpeechScope = {
  __spoken?: SpokenUtterance[];
  __cancelled?: number;
};

async function installFakeSynthesis(
  page: Page,
  voices: FakeVoice[] = [],
  options: { endDelayMs?: number; voicesDelayMs?: number } = {},
) {
  const endDelayMs = options.endDelayMs ?? 0;
  const voicesDelayMs = options.voicesDelayMs ?? 0;

  await page.addInitScript(
    (input: { available: FakeVoice[]; endDelay: number; voicesDelay: number }) => {
      const scope = window as unknown as SpeechScope;
      scope.__spoken = [];
      scope.__cancelled = 0;

      class FakeUtterance {
        text: string;
        lang = "";
        voice: FakeVoice | null = null;
        onstart: (() => void) | null = null;
        onend: (() => void) | null = null;
        onerror: ((event: { error: string }) => void) | null = null;

        constructor(text: string) {
          this.text = text;
        }
      }

      const listeners = new Set<() => void>();
      let ready = input.voicesDelay > 0 ? [] : input.available;
      if (input.voicesDelay > 0) {
        window.setTimeout(() => {
          ready = input.available;
          for (const listener of listeners) listener();
        }, input.voicesDelay);
      }

      const synthesis = {
        speaking: false,
        pending: false,
        speak(utterance: FakeUtterance) {
          scope.__spoken?.push({
            text: utterance.text,
            voice: utterance.voice?.name ?? null,
            at: Date.now(),
          });
          utterance.onstart?.();
          window.setTimeout(() => utterance.onend?.(), input.endDelay);
        },
        cancel() {
          scope.__cancelled = (scope.__cancelled ?? 0) + 1;
        },
        pause() {},
        resume() {},
        getVoices() {
          return ready;
        },
        addEventListener(type: string, listener: () => void) {
          if (type === "voiceschanged") listeners.add(listener);
        },
        removeEventListener(type: string, listener: () => void) {
          if (type === "voiceschanged") listeners.delete(listener);
        },
      };

      Object.defineProperty(window, "speechSynthesis", {
        configurable: true,
        value: synthesis,
      });
      Object.defineProperty(window, "SpeechSynthesisUtterance", {
        configurable: true,
        value: FakeUtterance,
      });
    },
    { available: voices, endDelay: endDelayMs, voicesDelay: voicesDelayMs },
  );
}

async function spoken(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as SpeechScope).__spoken?.map((item) => item.text) ?? [],
  );
}

async function spokenVoices(page: Page): Promise<(string | null)[]> {
  return page.evaluate(
    () => (window as unknown as SpeechScope).__spoken?.map((item) => item.voice) ?? [],
  );
}

async function cancelled(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as SpeechScope).__cancelled ?? 0);
}

async function sendPrompt(page: Page, text: string): Promise<void> {
  const composer = page.getByLabel("Message the agent");
  await composer.fill(text);
  await composer.press("Enter");
}

test("read aloud speaks each sentence as it streams and survives a reload", async ({ page }) => {
  await installFakeSynthesis(page);
  await signUp(page, "Read Aloud Tester");

  const turnOn = page.getByRole("button", { name: "Turn on read aloud" });
  await expect(turnOn).toHaveAttribute("aria-pressed", "false");
  await turnOn.click();

  const turnOff = page.getByRole("button", { name: "Turn off read aloud" });
  await expect(turnOff).toHaveAttribute("aria-pressed", "true");

  await sendPrompt(page, "Plan the schema. Then write the migration.");

  await expect
    .poll(async () => (await spoken(page))[0], { timeout: 15_000, intervals: [50] })
    .toBe("Stub agent: Plan the schema.");
  await expect(page.getByRole("button", { name: "Stop the run" })).toBeVisible();

  await expect
    .poll(() => spoken(page), { timeout: 15_000, intervals: [50] })
    .toEqual(["Stub agent: Plan the schema.", "Then write the migration."]);
  await expect(page.getByTestId("chat-panel")).toContainText("Then write the migration.");
  await expect(page.getByRole("button", { name: "Stop the run" })).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId("chat-panel")).toContainText("Stub agent: Plan the schema.");
  await expect(page.getByRole("button", { name: "Turn off read aloud" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(await spoken(page)).toEqual([]);
});

test("the settings page changes the preference the composer follows", async ({ page }) => {
  await installFakeSynthesis(page);
  await signUp(page, "Read Aloud Settings");

  await page.goto("/dashboard/settings");
  const toggle = page.getByRole("switch", { name: "Read agent replies aloud" });
  await expect(toggle).toHaveAttribute("aria-checked", "false");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Turn off read aloud" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.goto("/dashboard/settings");
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();

  await page.goto("/dashboard");
  await expect(page.getByRole("button", { name: "Turn on read aloud" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("a reply can be read again from its own speaker", async ({ page }) => {
  await installFakeSynthesis(page);
  await signUp(page, "Read Aloud Replay");

  await sendPrompt(page, "Plan the schema. Then ship it.");
  await expect(page.getByTestId("chat-panel")).toContainText("Stub agent: Plan the schema.");
  await expect(page.getByRole("button", { name: "Stop the run" })).toHaveCount(0);
  expect(await spoken(page)).toEqual([]);

  const replay = page.getByRole("button", { name: "Read aloud", exact: true }).last();
  await expect(replay).toBeVisible();
  await replay.click();

  await expect
    .poll(() => spoken(page), { timeout: 15_000, intervals: [50] })
    .toEqual(["Stub agent: Plan the schema.", "Then ship it."]);
});

test("stopping the prompt cancels the queue and keeps the reply read", async ({ page }) => {
  await installFakeSynthesis(page, [], { endDelayMs: 5000 });
  await signUp(page, "Read Aloud Stop Prompt");

  await page.getByRole("button", { name: "Turn on read aloud" }).click();
  await sendPrompt(page, "Plan the schema. Then ship it.");

  await expect
    .poll(async () => (await spoken(page))[0], { timeout: 15_000, intervals: [50] })
    .toBe("Stub agent: Plan the schema.");
  await page.getByRole("button", { name: "Stop the run" }).click();
  expect(await cancelled(page)).toBeGreaterThan(0);

  await expect(page.getByRole("button", { name: "Stop the run" })).toHaveCount(0);
  expect(await spoken(page)).not.toContain("Then ship it.");
});

test("a reply's speaker stops it instead of starting it again", async ({ page }) => {
  await installFakeSynthesis(page, [], { endDelayMs: 5000 });
  await signUp(page, "Read Aloud Stop");

  await sendPrompt(page, "Plan the schema. Then ship it.");
  await expect(page.getByTestId("chat-panel")).toContainText(
    "Stub agent: Plan the schema. Then ship it.",
  );
  await expect(page.getByRole("button", { name: "Stop the run" })).toHaveCount(0);
  const replay = page.getByRole("button", { name: "Read aloud", exact: true }).last();
  await expect(replay).toBeVisible();

  await replay.click();
  await expect
    .poll(() => spoken(page), { timeout: 15_000, intervals: [50] })
    .toEqual(["Stub agent: Plan the schema.", "Then ship it."]);
  const stop = page.getByRole("button", { name: "Stop reading aloud", exact: true }).last();
  await expect(stop).toBeVisible();
  const queued = await spoken(page);
  const cancelledBefore = await cancelled(page);

  await stop.click();
  await expect.poll(() => cancelled(page)).toBeGreaterThan(cancelledBefore);
  expect(await spoken(page)).toEqual(queued);
});

test("the voice chosen in settings is the one that reads replies and is re-read when voices arrive", async ({
  page,
}) => {
  await installFakeSynthesis(
    page,
    [
      { name: "Test Male", lang: "en-GB", default: false },
      { name: "Test Female", lang: "en-US", default: true },
    ],
    { voicesDelayMs: 100 },
  );
  await signUp(page, "Read Aloud Voice");

  await page.goto("/dashboard/settings");
  const picker = page.getByRole("combobox", { name: "Voice" });
  await expect(picker).toContainText("Browser default");
  await expect(
    page.getByText(
      "Voices come from your browser and operating system, so the list differs between devices.",
    ),
  ).toBeVisible();
  await picker.click();
  await page.getByRole("option", { name: "Test Male", exact: true }).click();
  await expect(picker).toContainText("Test Male");
  await page.getByRole("button", { name: "Save preferences" }).click();
  await expect(page.getByText("Preferences saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("combobox", { name: "Voice" })).toContainText("Test Male");

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Turn on read aloud" }).click();
  await sendPrompt(page, "Plan the schema");

  await expect.poll(() => spoken(page)).not.toHaveLength(0);
  expect(await spokenVoices(page)).toContain("Test Male");
  expect(await spokenVoices(page)).not.toContain("Test Female");
});

test("read aloud is off by default, and turning it off silences the queue", async ({ page }) => {
  await installFakeSynthesis(page);
  await signUp(page, "Read Aloud Off");

  await sendPrompt(page, "Plan the schema");
  await expect(page.getByTestId("chat-panel")).toContainText("Stub agent: Plan the schema");
  await expect(page.getByRole("button", { name: "Stop the run" })).toHaveCount(0);
  expect(await spoken(page)).toEqual([]);

  await page.getByRole("button", { name: "Turn on read aloud" }).click();
  await sendPrompt(page, "Plan the schema. Then ship the release.");

  await expect
    .poll(async () => (await spoken(page))[0], { timeout: 15_000, intervals: [50] })
    .toBe("Stub agent: Plan the schema.");
  await page.getByRole("button", { name: "Turn off read aloud" }).click();
  expect(await cancelled(page)).toBeGreaterThan(0);
  await expect(page.getByTestId("chat-panel")).toContainText(
    "Stub agent: Plan the schema. Then ship the release.",
  );
  await expect(page.getByRole("button", { name: "Stop the run" })).toHaveCount(0);

  await sendPrompt(page, "Plan the schema once more");
  await expect(page.getByTestId("chat-panel")).toContainText(
    "Stub agent: Plan the schema once more",
  );
  expect(await spoken(page)).not.toContainEqual(expect.stringContaining("once more"));
});
