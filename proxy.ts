import { NextResponse, type NextRequest } from "next/server";
import { PROJECT_SLUG_HEADER, subdomainFromHost } from "@/lib/domain";

/**
 * Resolves the active project from the request's subdomain and forwards it to
 * server code via the `x-project-slug` request header. The header is always
 * (re)written from the Host header — never trusted from the incoming request —
 * so it can't be spoofed by a client. Server code resolves the slug to a real
 * project (see lib/project.ts); this proxy only does string parsing, so it
 * stays Edge-safe and never touches the database.
 */
export function proxy(request: NextRequest) {
  const slug = subdomainFromHost(request.headers.get("host"));

  const headers = new Headers(request.headers);
  if (slug) headers.set(PROJECT_SLUG_HEADER, slug);
  else headers.delete(PROJECT_SLUG_HEADER);

  return NextResponse.next({ request: { headers } });
}

export const config = {
  // Run on pages and server actions, but skip Next internals, static files,
  // and the health check (which must answer on any host, project or not).
  matcher: ["/((?!_next/|api/health|favicon.ico|.*\\.[\\w]+$).*)"],
};
