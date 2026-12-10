import { describe, expect, it } from "vitest";

import { readSelectedThread, rememberSelectedThread } from "./chat-selection";

function memoryStorage(): {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
} {
  const values = new Map<string, string>();

  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

describe("the selected chat across reloads", () => {
  it("remembers the chat a person opened", () => {
    const storage = memoryStorage();

    rememberSelectedThread(storage, "thread-2");

    expect(readSelectedThread(storage)).toBe("thread-2");
  });

  it("has no selection before a chat is opened", () => {
    expect(readSelectedThread(memoryStorage())).toBeNull();
  });

  it("forgets the selection when the chat is cleared", () => {
    const storage = memoryStorage();
    rememberSelectedThread(storage, "thread-2");

    rememberSelectedThread(storage, null);

    expect(readSelectedThread(storage)).toBeNull();
  });
});
