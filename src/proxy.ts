import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/admin/login", "/admin/forgot-password", "/admin/reset-password"];

/** Convenience redirect only. Every API call is authenticated and authorised on its own. */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/admin") return NextResponse.redirect(new URL("/admin/dashboard", request.url));
  if (!PUBLIC.includes(pathname) && !request.cookies.has("admin_session")) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/admin", "/admin/:path*"] };
