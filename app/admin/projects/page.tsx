import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth";
import { projectUrl } from "@/lib/project";
import { prisma } from "@/lib/db";
import { ROOT_DOMAIN } from "@/lib/domain";
import { ProjectsAdmin } from "@/components/admin/ProjectsAdmin";

export const metadata: Metadata = { title: "Projects" };

export default async function AdminProjectsPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login?next=/admin/projects");
  if (!user.isAdmin) {
    return (
      <div className="mx-auto mt-12 max-w-md rounded-2xl border border-stone-200 bg-white p-6 text-center">
        <h1 className="text-lg font-semibold text-stone-900">Super-admins only</h1>
        <p className="mt-1 text-sm text-stone-500">
          Managing projects is limited to super-admins. Promote an account with{" "}
          <code className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-xs">npm run make-admin -- {user.email}</code>
        </p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium text-violet-700 hover:underline">
          Back
        </Link>
      </div>
    );
  }

  const projects = await prisma.project.findMany({
    orderBy: [{ archived: "asc" }, { name: "asc" }],
    include: {
      _count: { select: { posts: true } },
      members: {
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  const data = await Promise.all(
    projects.map(async (p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      tagline: p.tagline,
      archived: p.archived,
      postCount: p._count.posts,
      url: await projectUrl(p.slug),
      members: p.members.map((m) => ({
        id: m.id,
        userName: m.user.name,
        userEmail: m.user.email,
      })),
    })),
  );

  return (
    <div className="mx-auto max-w-3xl">
      <section className="py-6">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Projects</h1>
        <p className="mt-1 text-sm text-stone-500">
          Each project lives at{" "}
          <code className="rounded bg-stone-100 px-1.5 py-0.5 font-mono text-xs">&lt;slug&gt;.{ROOT_DOMAIN}</code>{" "}
          with its own board, roadmap, and changelog. Add per-project admins by the email of a registered account.
        </p>
      </section>

      <ProjectsAdmin projects={data} />
    </div>
  );
}
