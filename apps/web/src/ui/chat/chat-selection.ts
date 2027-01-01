export type ChatSelectionStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

const SELECTED_THREAD_KEY = "agentic-whiteboard.chat.selected-thread";

function keyFor(organizationId: string): string {
  return `${SELECTED_THREAD_KEY}:${organizationId}`;
}

export function readSelectedThread(
  storage: ChatSelectionStorage,
  organizationId: string,
): string | null {
  const value = storage.getItem(keyFor(organizationId));

  return value === null || value.length === 0 ? null : value;
}

export function rememberSelectedThread(
  storage: ChatSelectionStorage,
  threadId: string | null,
  organizationId: string,
): void {
  if (threadId === null) {
    storage.removeItem(keyFor(organizationId));
    return;
  }

  storage.setItem(keyFor(organizationId), threadId);
}
