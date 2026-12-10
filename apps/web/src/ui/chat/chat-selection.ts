export type ChatSelectionStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

const SELECTED_THREAD_KEY = "agentic-whiteboard.chat.selected-thread";

export function readSelectedThread(storage: ChatSelectionStorage): string | null {
  const value = storage.getItem(SELECTED_THREAD_KEY);

  return value === null || value.length === 0 ? null : value;
}

export function rememberSelectedThread(
  storage: ChatSelectionStorage,
  threadId: string | null,
): void {
  if (threadId === null) {
    storage.removeItem(SELECTED_THREAD_KEY);
    return;
  }

  storage.setItem(SELECTED_THREAD_KEY, threadId);
}
