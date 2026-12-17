export type ChatSelectionStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

const SELECTED_THREAD_KEY = "agentic-whiteboard.chat.selected-thread";

function keyFor(accountId: string): string {
  return `${SELECTED_THREAD_KEY}:${accountId}`;
}

export function readSelectedThread(
  storage: ChatSelectionStorage,
  accountId: string,
): string | null {
  const value = storage.getItem(keyFor(accountId));

  return value === null || value.length === 0 ? null : value;
}

export function rememberSelectedThread(
  storage: ChatSelectionStorage,
  threadId: string | null,
  accountId: string,
): void {
  if (threadId === null) {
    storage.removeItem(keyFor(accountId));
    return;
  }

  storage.setItem(keyFor(accountId), threadId);
}
