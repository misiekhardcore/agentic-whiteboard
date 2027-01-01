import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

import { routes } from "@/src/routes";

const AUTH_PAGES: readonly string[] = [routes.signIn, routes.signUp];

export function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  if (AUTH_PAGES.includes(pathname)) return NextResponse.next();
  if (getSessionCookie(request)) return NextResponse.next();

  const signIn = new URL(routes.signIn, request.url);
  signIn.searchParams.set("redirectTo", pathname + request.nextUrl.search);
  return NextResponse.redirect(signIn);
}

export const config = {
  matcher: ["/workspaces/:path*", "/dashboard/:path*"],
};
