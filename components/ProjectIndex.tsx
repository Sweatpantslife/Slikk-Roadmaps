import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { projectUrl } from "@/lib/project";
import { SITE, projectChipClass } from "@/lib/config";

/**
 * Root-domain landing: a directory of every project, each linking out to its
 * own subdomain. Shown at `/` when there's no active project (the apex host).
 */
export async function ProjectIndex() {
  const [projects, user] = await Promise.all([
    prisma.project.findMany({
      where: { archived: false },
      orderBy: { name: "asc" },
      include: { _count: { select: { posts: true } } },
    }),
    getCurrentUser(),
  ]);

  const cards = await Promise.all(
    projects.map(async (p) => ({ ...p, url: await projectUrl(p.slug) })),
  );

  return (
    <div>
      <section className="py-8 sm:py-12">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900 sm:text-3xl">
          {SITE.name} feedback
        </h1>
        <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-stone-500">
          Pick a project to share feedback, follow its roadmap, and see what just shipped. Each one
          lives on its own space.
        </p>
        {user?.isAdmin && (
          <Link
            href="/admin/projects"
            className="mt-3 inline-block text-sm font-medium text-violet-700 hover:underline"
          >
            Manage projects →
          </Link>
        )}
      </section>

      {cards.length === 0 ? (
        <div className="rounded-xl border border-dashed border-stone-300 bg-white px-6 py-16 text-center">
          <p className="text-base font-medium text-stone-700">No projects yet</p>
          <p className="mt-1 text-sm text-stone-500">
            {user?.isAdmin ? (
              <>
                Create the first one in{" "}
                <Link href="/admin/projects" className="font-medium text-violet-700 underline">
                  project settings
                </Link>
                .
              </>
            ) : (
              "Check back soon — projects will appear here."
            )}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {cards.map((p) => (
            <a
              key={p.id}
              href={p.url}
              className="group flex flex-col rounded-2xl border border-stone-200 bg-white p-5 transition-all hover:border-violet-200 hover:shadow-sm"
            >
              <div className="flex items-center justify-between gap-3">
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${projectChipClass(p.slug)}`}
                >
                  {p.slug}
                </span>
                <span className="text-xs text-stone-400">
                  {p._count.posts} {p._count.posts === 1 ? "post" : "posts"}
                </span>
              </div>
              <h2 className="mt-3 text-lg font-semibold text-stone-900 group-hover:text-violet-700">
                {p.name}
              </h2>
              {p.tagline && <p className="mt-1 text-sm leading-relaxed text-stone-500">{p.tagline}</p>}
              <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-violet-700">
                Open board →
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
