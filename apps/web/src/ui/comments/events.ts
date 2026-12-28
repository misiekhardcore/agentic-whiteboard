export type CommentAnchorState = "live" | "outdated";

type FocusDetail = { threadId?: unknown };
type StateDetail = { threadId?: unknown; state?: unknown };

const FOCUS_EVENT = "comments:focus";
const STATE_EVENT = "comments:state";

export function focusCommentThread(threadId: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(FOCUS_EVENT, { detail: { threadId } }));
}

export function onCommentFocus(handler: (threadId: string) => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<FocusDetail>).detail;
    if (typeof detail?.threadId === "string") handler(detail.threadId);
  };
  window.addEventListener(FOCUS_EVENT, listener);
  return () => window.removeEventListener(FOCUS_EVENT, listener);
}

export function reportCommentState(threadId: string, state: CommentAnchorState): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STATE_EVENT, { detail: { threadId, state } }));
}

export function onCommentState(
  handler: (threadId: string, state: CommentAnchorState) => void,
): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<StateDetail>).detail;
    if (typeof detail?.threadId !== "string") return;
    if (detail.state !== "live" && detail.state !== "outdated") return;
    handler(detail.threadId, detail.state);
  };
  window.addEventListener(STATE_EVENT, listener);
  return () => window.removeEventListener(STATE_EVENT, listener);
}
