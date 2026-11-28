"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/**
 * One navigation destination with the current page stated for assistive
 * technology. `exact` is for a link whose href also prefixes its siblings, such
 * as settings, where every section lives under `/dashboard`.
 */
export function NavLink({
  href,
  label,
  exact = false,
}: {
  href: string;
  label: string;
  exact?: boolean;
}) {
  const pathname = usePathname();
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={
        active
          ? "font-medium text-foreground"
          : "text-muted-foreground transition-colors hover:text-foreground"
      }
    >
      {label}
    </Link>
  );
}
