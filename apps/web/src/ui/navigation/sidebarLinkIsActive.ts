export type SidebarLinkMatch = {
  href: string;
  exact?: boolean;
  exclude?: readonly string[];
};

function isWithin(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function sidebarLinkIsActive(
  pathname: string,
  { href, exact = false, exclude = [] }: SidebarLinkMatch,
): boolean {
  if (exclude.some((excluded) => isWithin(pathname, excluded))) return false;

  return exact ? pathname === href : isWithin(pathname, href);
}
