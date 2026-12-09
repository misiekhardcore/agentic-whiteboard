"use client";

import { SidebarMenuButton, SidebarMenuItem } from "@konopskidev/ui/components/sidebar";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { sidebarLinkIsActive } from "./sidebarLinkIsActive";

export function SidebarMenuLink({
  href,
  exact = false,
  exclude,
  children,
}: {
  href: string;
  exact?: boolean;
  exclude?: readonly string[];
  children: ReactNode;
}) {
  const pathname = usePathname() ?? "";
  const active = sidebarLinkIsActive(pathname, { href, exact, exclude });

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active}>
        <Link href={href}>{children}</Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
