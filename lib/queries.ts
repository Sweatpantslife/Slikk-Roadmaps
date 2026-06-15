import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import type { Category, Sort, Status } from "@/lib/types";
import type { Prisma } from "@prisma/client";

const TRENDING_WINDOW_DAYS = 14;

export type BoardFilters = {
  projectId: string;
  q?: string;
  category?: Category;
  sort: Sort;
};

export type BoardPost = Prisma.PostGetPayload<{
  include: { author: { select: { name: true } }; _count: { select: { comments: true } } };
}> & { recentVotes: number };

function boardWhere({ projectId, q, category }: Omit<BoardFilters, "sort">): Prisma.PostWhereInput {
  return {
    projectId,
    ...(category ? { category } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { body: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
}

export async function getBoardPosts(filters: BoardFilters): Promise<BoardPost[]> {
  const since = new Date(Date.now() - TRENDING_WINDOW_DAYS * 24 * 60 * 60 * 1000);

  const posts = await prisma.post.findMany({
    where: boardWhere(filters),
    include: {
      author: { select: { name: true } },
      _count: { select: { comments: true, votes: { where: { createdAt: { gte: since } } } } },
    },
    orderBy:
      filters.sort === "new"
        ? [{ createdAt: "desc" }]
        : [{ voteCount: "desc" }, { createdAt: "desc" }],
  });

  const withRecent = posts.map((p) => ({ ...p, recentVotes: p._count.votes }));

  if (filters.sort === "trending") {
    withRecent.sort(
      (a, b) =>
        b.recentVotes - a.recentVotes ||
        b.voteCount - a.voteCount ||
        b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  // Pinned posts float to the top in every sort.
  withRecent.sort((a, b) => Number(b.pinned) - Number(a.pinned));
  return withRecent;
}

/** Tab counts for the board: total + per category, honoring search filters. */
export async function getCategoryCounts(filters: Omit<BoardFilters, "sort" | "category">) {
  const grouped = await prisma.post.groupBy({
    by: ["category"],
    where: boardWhere({ ...filters, category: undefined }),
    _count: { _all: true },
  });
  const byCategory = Object.fromEntries(grouped.map((g) => [g.category, g._count._all]));
  const total = grouped.reduce((sum, g) => sum + g._count._all, 0);
  return { total, byCategory: byCategory as Record<string, number> };
}

/** The set of post ids the signed-in user has voted for (among the given ids). */
export async function getVotedPostIds(postIds: string[]): Promise<Set<string>> {
  const user = await getCurrentUser();
  if (!user || postIds.length === 0) return new Set();
  const votes = await prisma.vote.findMany({
    where: { userId: user.id, postId: { in: postIds } },
    select: { postId: true },
  });
  return new Set(votes.map((v) => v.postId));
}

const SHIPPED_LIMIT = 30;

export async function getRoadmapPosts(projectId: string) {
  const include = { _count: { select: { comments: true } } } as const;
  const [planned, inProgress, shipped] = await Promise.all([
    prisma.post.findMany({
      where: { projectId, status: "PLANNED" satisfies Status },
      include,
      orderBy: [{ voteCount: "desc" }, { createdAt: "desc" }],
    }),
    prisma.post.findMany({
      where: { projectId, status: "IN_PROGRESS" satisfies Status },
      include,
      orderBy: [{ voteCount: "desc" }, { createdAt: "desc" }],
    }),
    prisma.post.findMany({
      where: { projectId, status: "SHIPPED" satisfies Status },
      include,
      orderBy: [{ shippedAt: "desc" }],
      take: SHIPPED_LIMIT,
    }),
  ]);
  return { planned, inProgress, shipped };
}

/** A post by id, scoped to its project so it 404s on the wrong subdomain. */
export async function getPost(id: string, projectId: string) {
  return prisma.post.findFirst({
    where: { id, projectId },
    include: {
      author: { select: { name: true } },
      comments: { orderBy: { createdAt: "asc" }, include: { author: { select: { name: true } } } },
      _count: { select: { comments: true } },
    },
  });
}

export async function isSubscribed(postId: string): Promise<boolean> {
  const user = await getCurrentUser();
  if (!user) return false;
  const sub = await prisma.subscription.findUnique({
    where: { postId_userId: { postId, userId: user.id } },
    select: { id: true },
  });
  return !!sub;
}

/** Notifications are filtered to the active project (via their related post). */
function notificationWhere(userId: string, projectId: string): Prisma.NotificationWhereInput {
  return { userId, OR: [{ post: { projectId } }, { postId: null }] };
}

export async function getUnreadNotificationCount(projectId: string): Promise<number> {
  const user = await getCurrentUser();
  if (!user) return 0;
  return prisma.notification.count({ where: { ...notificationWhere(user.id, projectId), readAt: null } });
}

const NOTIFICATIONS_LIMIT = 50;

export async function getNotifications(projectId: string) {
  const user = await getCurrentUser();
  if (!user) return [];
  return prisma.notification.findMany({
    where: notificationWhere(user.id, projectId),
    orderBy: { createdAt: "desc" },
    take: NOTIFICATIONS_LIMIT,
  });
}

export async function getChangelogEntries(projectId: string, includeUnpublished = false) {
  return prisma.changelogEntry.findMany({
    where: { projectId, ...(includeUnpublished ? {} : { published: true }) },
    orderBy: { publishedAt: "desc" },
  });
}
