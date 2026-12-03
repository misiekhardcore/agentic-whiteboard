/**
 * A room revision as it travels between the app and its room owner. It is
 * opaque to callers: compare it, do not take it apart. The owner's own
 * bookkeeping counts numbers, so these two helpers are the only place the
 * `rev-<n>` shape lives.
 */
export function revisionString(value: number): string {
  return `rev-${value}`;
}

/** The number a `rev-<n>` revision carries; anything else counts as zero. */
export function revisionNumber(revision: string): number {
  const match = /^rev-(\d+)$/.exec(revision);
  return match === null ? 0 : Number(match[1]);
}
