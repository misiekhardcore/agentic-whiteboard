import type { ChatThreadSummary } from "@v2/contracts";

export type ChatThreadsState = {
  threads: ChatThreadSummary[];
  selectedId: string | null;
  loading: boolean;
  error: string | null;
  notice: string | null;
  listError: string | null;
  historyOpen: boolean;
  renaming: boolean;
  titleDraft: string;
  confirmDelete: boolean;
};

export const initialChatThreadsState: ChatThreadsState = {
  threads: [],
  selectedId: null,
  loading: true,
  error: null,
  notice: null,
  listError: null,
  historyOpen: false,
  renaming: false,
  titleDraft: "",
  confirmDelete: false,
};

export type ChatThreadsAction =
  | { type: "list-loaded"; threads: ChatThreadSummary[] }
  | { type: "list-failed"; message: string }
  | { type: "idle" }
  | { type: "opening"; threadId: string }
  | { type: "opened" }
  | { type: "open-failed"; message: string }
  | { type: "created"; thread: ChatThreadSummary }
  | { type: "renamed"; thread: ChatThreadSummary }
  | { type: "notice"; message: string | null }
  | { type: "history-opened" }
  | { type: "history-closed" }
  | { type: "rename-started"; title: string }
  | { type: "rename-cancelled" }
  | { type: "title-drafted"; title: string }
  | { type: "delete-asked" }
  | { type: "delete-cancelled" }
  | { type: "cleared" };

export function chatThreadsReducer(
  state: ChatThreadsState,
  action: ChatThreadsAction,
): ChatThreadsState {
  switch (action.type) {
    case "list-loaded":
      return { ...state, threads: action.threads, listError: null };
    case "list-failed":
      return { ...state, listError: action.message, loading: false };
    case "idle":
      return { ...state, loading: false };
    case "opening":
      return {
        ...state,
        selectedId: action.threadId,
        loading: true,
        error: null,
        historyOpen: false,
        renaming: false,
        confirmDelete: false,
      };
    case "opened":
      return { ...state, loading: false, error: null };
    case "open-failed":
      return { ...state, loading: false, error: action.message };
    case "created":
      return {
        ...state,
        threads: [action.thread, ...state.threads],
        selectedId: action.thread.id,
        loading: false,
        error: null,
        notice: null,
        historyOpen: false,
        renaming: false,
        confirmDelete: false,
      };
    case "renamed":
      return {
        ...state,
        threads: state.threads.map((thread) =>
          thread.id === action.thread.id ? action.thread : thread,
        ),
        renaming: false,
        notice: null,
      };
    case "notice":
      return { ...state, notice: action.message };
    case "history-opened":
      return { ...state, historyOpen: true, renaming: false, confirmDelete: false };
    case "history-closed":
      return { ...state, historyOpen: false };
    case "rename-started":
      return {
        ...state,
        renaming: true,
        titleDraft: action.title,
        confirmDelete: false,
      };
    case "rename-cancelled":
      return { ...state, renaming: false };
    case "title-drafted":
      return { ...state, titleDraft: action.title };
    case "delete-asked":
      return { ...state, confirmDelete: true, renaming: false };
    case "delete-cancelled":
      return { ...state, confirmDelete: false };
    case "cleared":
      return { ...state, selectedId: null, loading: false, error: null, historyOpen: false };
  }
}
