import { cache } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import type { Project, User } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { PROJECT_SLUG_HEADER, ROOT_DOMAIN, stripPort } from "@/lib/domain";

/** The project slug carried on the request by the middleware, or null at the root. */
export const getActiveProjectSlug = cache(async (): Promise<string | null> => {
  const h = await headers();
  return h.get(PROJECT_SLUG_HEADER) || null;
});

/** The project for the current subdomain, or null at the root (or unknown slug). */
export const getActiveProject = cache(async (): Promise<Project | null> => {
  const slug = await getActiveProjectSlug();
  if (!slug) return null;
  return prisma.project.findFirst({ where: { slug, archived: false } });
});

/**
 * For content pages (board/roadmap/changelog/posts/notifications) that require a
 * project: returns it, 404s on an unknown subdomain, and sends the bare root
 * domain back to the project index at `/`.
 */
export async function requireActiveProject(): Promise<Project> {
  const project = await getActiveProject();
  if (project) return project;
  if (await getActiveProjectSlug()) notFound();
  redirect("/");
}

/** Whether a user may administer a project (global super-admin or a member). */
export async function canAdminProject(user: User | null, projectId: string): Promise<boolean> {
  if (!user) return false;
  if (user.isAdmin) return true;
  const member = await prisma.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: user.id } },
    select: { id: true },
  });
  return !!member;
}

/** Throws unless the signed-in user can administer the given project. */
export async function requireProjectAdmin(projectId: string): Promise<User> {
  const user = await getCurrentUser();
  if (!user || !(await canAdminProject(user, projectId))) throw new Error("Not authorized");
  return user;
}

/** Throws unless the active subdomain's project may be administered by the user. */
export async function requireActiveProjectAdmin(): Promise<{ project: Project; user: User }> {
  const project = await requireActiveProject();
  const user = await requireProjectAdmin(project.id);
  return { project, user };
}

/** Global super-admins only (project creation, cross-project management). */
export async function requireSuperAdmin(): Promise<User> {
  const user = await getCurrentUser();
  if (!user?.isAdmin) throw new Error("Not authorized");
  return user;
}

/**
 * Absolute URL for a project's subdomain, derived from the current request so
 * links keep the right scheme and dev port (e.g. http://acme.localhost:3000).
 */
export async function projectUrl(slug: string, path = "/"): Promise<string> {
  const h = await headers();
  const host = h.get("host") ?? ROOT_DOMAIN;
  const hostname = stripPort(host);
  const port = host.includes(":") ? `:${host.split(":")[1]}` : "";
  const proto =
    h.get("x-forwarded-proto") ??
    (hostname === "localhost" || hostname.endsWith(".localhost") || hostname === "127.0.0.1"
      ? "http"
      : "https");
  return `${proto}://${slug}.${ROOT_DOMAIN}${port}${path}`;
}
