const LIVE_PATHS = [
  /^\/workspaces\/?$/,
  /^\/workspaces\/[^/]+\/?$/,
  /^\/dashboard\/organization\/?$/,
];

export function followsLiveChanges(pathname: string): boolean {
  return LIVE_PATHS.some((pattern) => pattern.test(pathname));
}
