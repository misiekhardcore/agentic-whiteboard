export type CommentAnchorState = "live" | "outdated";

type CommentFocus = { threadId: string | null; nonce: number };

type CommentStoreState = {
  activeThreadId: string | null;
  focus: CommentFocus;
  threadStates: Record<string, CommentAnchorState>;
};

const initialState: CommentStoreState = {
  activeThreadId: null,
  focus: { threadId: null, nonce: 0 },
  threadStates: {},
};

let state: CommentStoreState = initialState;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeCommentStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCommentStoreSnapshot(): CommentStoreState {
  return state;
}

export function setActiveCommentThread(threadId: string | null): void {
  if (state.activeThreadId === threadId) return;
  state = { ...state, activeThreadId: threadId };
  emit();
}

export function focusCommentThread(threadId: string): void {
  state = {
    ...state,
    activeThreadId: threadId,
    focus: { threadId, nonce: state.focus.nonce + 1 },
  };
  emit();
}

export function reportCommentState(threadId: string, anchorState: CommentAnchorState): void {
  if (state.threadStates[threadId] === anchorState) return;
  state = { ...state, threadStates: { ...state.threadStates, [threadId]: anchorState } };
  emit();
}

export function resetCommentStore(): void {
  state = initialState;
  emit();
}
