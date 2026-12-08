export function revisionString(value: number): string {
  return `rev-${value}`;
}

export function revisionNumber(revision: string): number {
  const match = /^rev-(\d+)$/.exec(revision);
  return match === null ? 0 : Number(match[1]);
}
