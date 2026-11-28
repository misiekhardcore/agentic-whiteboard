/**
 * One dataset a successful call changed. The browser re-reads through its own
 * authorization; a change is a hint, never a row.
 */
export type Change = {
  key: string;
  scope: "person" | "account";
};

/**
 * The datasets a surface can re-read. A capability names one of these rather
 * than a route, so a publisher does not have to know which page happened to
 * render the change.
 */
export const CHANGE_KEYS = {
  workspaces: "workspaces",
} as const;
