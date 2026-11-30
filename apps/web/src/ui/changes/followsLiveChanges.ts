/**
 * The pages that ask for live changes. Only a page showing a dataset a
 * capability publishes to has something to re-read, and a public page has no
 * session to mint a token from — asking there could only answer 401 and log a
 * failed subscription on every visit.
 *
 * `/dashboard` is not listed because that page does not exist yet; it joins the
 * gate when it lands. `/dashboard/organization` is listed because it shows the
 * account's members and invitations, which member writes publish.
 */
const LIVE_PATHS = [
  /^\/workspaces\/?$/,
  /^\/workspaces\/[^/]+\/?$/,
  /^\/dashboard\/organization\/?$/,
];

export function followsLiveChanges(pathname: string): boolean {
  return LIVE_PATHS.some((pattern) => pattern.test(pathname));
}
