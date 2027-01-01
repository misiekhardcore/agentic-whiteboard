"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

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
  const ariaCurrent = active ? "page" : undefined;

  return (
    <Link
      href={href}
      aria-current={ariaCurrent}
      className={
        active
          ? "no-underline font-medium text-foreground"
          : "no-underline text-muted-foreground transition-colors hover:text-foreground"
      }
    >
      {label}
    </Link>
  );
}
