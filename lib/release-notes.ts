/**
 * Automated release notes.
 *
 * Every post marked SHIPPED stays "pending" until it's covered by a changelog
 * entry (Post.changelogEntryId). Generation runs per project: it gathers that
 * project's pending shipped posts, buckets them into New / Improved / Fixed
 * from their category, and writes one markdown changelog entry for the project
 * — as a draft for review, or published directly.
 *
 * Triggered from the admin UI (/admin/changelog, active project), the CLI
 * (`npm run release-notes`, every project), or POST /api/release-notes for
 * cron jobs (every project).
 *
 * App repos can also submit agent-written notes directly via
 * POST /api/release-notes/ingest (which targets a project by slug) — commits
 * carrying a `Fixes-Feedback:` trailer auto-ship the referenced feedback posts
 * (see shipCoveredPosts).
 */

import { prisma } from "@/lib/db";
import { formatDate } from "@/lib/format";
import { CHANGELOG_LABELS, isCategory, type Category, type ChangelogLabel } from "@/lib/types";

const CATEGORY_LABEL: Record<Category, ChangelogLabel> = {
  FEATURE: "NEW",
  IMPROVEMENT: "IMPROVED",
  BUG: "FIXED",
};

const SECTION_HEADING: Record<ChangelogLabel, string> = {
  NEW: "New",
  IMPROVED: "Improved",
  FIXED: "Fixed",
};

export type PendingPost = {
  id: string;
  title: string;
  category: string;
  voteCount: number;
};

/** A project's shipped posts that no changelog entry covers yet, most-voted first. */
export async function getPendingShippedPosts(projectId: string): Promise<PendingPost[]> {
  return prisma.post.findMany({
    where: { projectId, status: "SHIPPED", changelogEntryId: null },
    select: { id: true, title: true, category: true, voteCount: true },
    orderBy: [{ voteCount: "desc" }, { shippedAt: "desc" }],
  });
}

function escapeMarkdown(text: string): string {
  return text.replace(/[[\]]/g, "\\$&");
}

/** Title, markdown body, and labels for one project's release notes. */
export function composeEntry(projectName: string, posts: PendingPost[], now: Date) {
  const byLabel = new Map<ChangelogLabel, PendingPost[]>();
  for (const post of posts) {
    const label = isCategory(post.category) ? CATEGORY_LABEL[post.category] : "IMPROVED";
    byLabel.set(label, [...(byLabel.get(label) ?? []), post]);
  }

  const labels = CHANGELOG_LABELS.filter((label) => byLabel.has(label));
  const sections = labels.map((label) => {
    const bullets = byLabel
      .get(label)!
      .map((p) => `- [${escapeMarkdown(p.title)}](/posts/${p.id}) — ${p.voteCount} ${p.voteCount === 1 ? "vote" : "votes"}`);
    return `### ${SECTION_HEADING[label]}\n\n${bullets.join("\n")}`;
  });

  return {
    title: `${projectName} release notes — ${formatDate(now)}`,
    body: `The latest ${projectName} updates, straight from the feedback board.\n\n${sections.join("\n\n")}`,
    labels: labels.join(","),
  };
}

export type GeneratedEntry = {
  entryId: string;
  projectId: string;
  projectSlug: string;
  projectName: string;
  title: string;
  postCount: number;
  published: boolean;
};

async function generateForProject(
  project: { id: string; slug: string; name: string },
  publish: boolean,
  now: Date,
): Promise<GeneratedEntry | null> {
  const posts = await getPendingShippedPosts(project.id);
  if (posts.length === 0) return null;

  const { title, body, labels } = composeEntry(project.name, posts, now);
  const entry = await prisma.changelogEntry.create({
    data: {
      title,
      body,
      labels,
      projectId: project.id,
      published: publish,
      publishedAt: now,
      posts: { connect: posts.map((p) => ({ id: p.id })) },
    },
  });

  return {
    entryId: entry.id,
    projectId: project.id,
    projectSlug: project.slug,
    projectName: project.name,
    title: entry.title,
    postCount: posts.length,
    published: entry.published,
  };
}

/**
 * Creates one changelog entry per project that has pending shipped posts and
 * marks those posts as covered. Pass `projectId` to scope to a single project
 * (the admin UI does); omit it to sweep every non-archived project (CLI / cron).
 * Idempotent: a re-run only picks up posts shipped since the last one.
 */
export async function generateReleaseNotes(
  options: { projectId?: string; publish?: boolean; now?: Date } = {},
): Promise<GeneratedEntry[]> {
  const { projectId, publish = false, now = new Date() } = options;

  const projects = await prisma.project.findMany({
    where: { archived: false, ...(projectId ? { id: projectId } : {}) },
    select: { id: true, slug: true, name: true },
    orderBy: { createdAt: "asc" },
  });

  const entries: GeneratedEntry[] = [];
  for (const project of projects) {
    const entry = await generateForProject(project, publish, now);
    if (entry) entries.push(entry);
  }
  return entries;
}

/**
 * Post ids referenced by `Fixes-Feedback:` trailers in commit messages.
 * Accepts a bare id or a full post URL ("…/posts/<id>").
 */
export function parseFeedbackTrailers(text: string): string[] {
  const ids = [...text.matchAll(/^\s*Fixes-Feedback:\s*(?:\S*\/posts\/)?([A-Za-z0-9]+)\/?\s*$/gim)].map(
    (m) => m[1],
  );
  return [...new Set(ids)];
}

export type ShipResult = {
  id: string;
  title?: string;
  result: "shipped" | "already_shipped" | "not_found";
};

/**
 * Marks posts as Shipped because a release covering them went out: stamps the
 * ship date, notifies subscribers (matching the admin triage flow), and
 * attaches each post to the given changelog entry unless another entry
 * already covers it. Posts are scoped to the entry's project so a release for
 * one project can't ship another's posts.
 */
export async function shipCoveredPosts(
  postIds: string[],
  entryId: string,
  projectId: string,
): Promise<ShipResult[]> {
  const results: ShipResult[] = [];
  for (const id of [...new Set(postIds)]) {
    const post = await prisma.post.findFirst({
      where: { id, projectId },
      select: { id: true, title: true, status: true, changelogEntryId: true },
    });
    if (!post) {
      results.push({ id, result: "not_found" });
      continue;
    }

    const alreadyShipped = post.status === "SHIPPED";
    await prisma.post.update({
      where: { id },
      data: {
        status: "SHIPPED",
        ...(alreadyShipped ? {} : { shippedAt: new Date() }),
        changelogEntryId: post.changelogEntryId ?? entryId,
      },
    });

    if (!alreadyShipped) {
      const subs = await prisma.subscription.findMany({
        where: { postId: id },
        select: { userId: true },
      });
      if (subs.length > 0) {
        await prisma.notification.createMany({
          data: subs.map((s) => ({
            userId: s.userId,
            postId: id,
            type: "STATUS_CHANGE",
            message: `“${post.title}” moved to Shipped`,
          })),
        });
      }
    }

    results.push({ id, title: post.title, result: alreadyShipped ? "already_shipped" : "shipped" });
  }
  return results;
}
