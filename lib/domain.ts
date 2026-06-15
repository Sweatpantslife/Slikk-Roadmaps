/**
 * Subdomain ↔ project mapping. Pure string helpers with no Node/Prisma imports
 * so they're safe to use from the Edge middleware as well as server code.
 *
 * Each project lives at `<slug>.ROOT_DOMAIN` (e.g. acme.feedback.example.com).
 * The apex (ROOT_DOMAIN itself, or www) is the "root" context — the project
 * index and super-admin land there, with no active project.
 *
 * In local dev ROOT_DOMAIN defaults to `localhost`, so projects resolve from
 * `<slug>.localhost:3000` (browsers route every *.localhost name to 127.0.0.1).
 */

/** Public root domain. Configure in production, e.g. `feedback.slikk.app`. */
export const ROOT_DOMAIN = (process.env.ROOT_DOMAIN ?? "localhost").trim().toLowerCase();

/** The request header the middleware uses to hand the slug to server code. */
export const PROJECT_SLUG_HEADER = "x-project-slug";

/** Slugs that can never be a project (they collide with infra hostnames). */
export const RESERVED_SLUGS = new Set([
  "www",
  "admin",
  "api",
  "app",
  "mail",
  "static",
  "assets",
  "cdn",
  "ftp",
  "ns",
  "ns1",
  "ns2",
]);

/** Drop the `:port` suffix from a host header value. */
export function stripPort(host: string): string {
  return host.split(":")[0]!.toLowerCase();
}

function isLocalhostName(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" ||
    hostname === "[::1]"
  );
}

/**
 * The project slug for a Host header, or null for the root/apex context (and
 * for any host that doesn't sit under ROOT_DOMAIN, e.g. a raw IP or the
 * platform's internal domain).
 */
export function subdomainFromHost(host: string | null | undefined): string | null {
  if (!host) return null;
  const hostname = stripPort(host);
  if (hostname === ROOT_DOMAIN || hostname === `www.${ROOT_DOMAIN}`) return null;
  if (!hostname.endsWith(`.${ROOT_DOMAIN}`)) return null;
  // Left-most label under the root domain is the project.
  const slug = hostname.slice(0, hostname.length - ROOT_DOMAIN.length - 1).split(".")[0]!;
  if (!slug || RESERVED_SLUGS.has(slug)) return null;
  return slug;
}

/**
 * Cookie `domain` for a request host so one session spans every subdomain.
 * Returns undefined (host-only cookie) on localhost or when the host doesn't
 * belong to ROOT_DOMAIN, which keeps Set-Cookie from being rejected.
 */
export function cookieDomainFor(host: string | null | undefined): string | undefined {
  if (!host) return undefined;
  const hostname = stripPort(host);
  if (isLocalhostName(hostname)) return undefined;
  if (hostname === ROOT_DOMAIN || hostname.endsWith(`.${ROOT_DOMAIN}`)) return `.${ROOT_DOMAIN}`;
  return undefined;
}

/** Validate a user-entered project slug (also used as the subdomain label). */
export function validateSlug(raw: string): { ok: true; slug: string } | { ok: false; error: string } {
  const slug = raw.trim().toLowerCase();
  if (slug.length < 2 || slug.length > 40) return { ok: false, error: "Slug must be 2–40 characters." };
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug))
    return { ok: false, error: "Use lowercase letters, numbers, and hyphens (not at the ends)." };
  if (RESERVED_SLUGS.has(slug)) return { ok: false, error: `“${slug}” is reserved — pick another slug.` };
  return { ok: true, slug };
}
