"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import {
  endSession,
  getCurrentUser,
  getDummyPasswordHash,
  hashPassword,
  isValidEmail,
  MIN_PASSWORD_LENGTH,
  requireUser,
  safeNextPath,
  startSession,
  verifyPassword,
} from "@/lib/auth";
import {
  canAdminProject,
  getActiveProject,
  requireActiveProjectAdmin,
  requireSuperAdmin,
} from "@/lib/project";
import { validateSlug } from "@/lib/domain";
import { SITE } from "@/lib/config";
import { generateReleaseNotes } from "@/lib/release-notes";
import { isCategory, isStatus, parseLabels, STATUS_META } from "@/lib/types";

export type FormState = { error?: string } | undefined;

/** Every page renders from the same few tables, so refresh the whole tree. */
function revalidateAll() {
  revalidatePath("/", "layout");
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export async function registerUser(_prev: FormState, formData: FormData): Promise<FormState> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeNextPath(String(formData.get("next") ?? ""));

  if (name.length < 2) return { error: "Tell us your name (at least 2 characters)." };
  if (name.length > 50) return { error: "Keep your name under 50 characters." };
  if (!isValidEmail(email)) return { error: "That doesn't look like a valid email address." };
  if (password.length < MIN_PASSWORD_LENGTH)
    return { error: `Use a password of at least ${MIN_PASSWORD_LENGTH} characters.` };

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) return { error: "An account with this email already exists — sign in instead." };

  const user = await prisma.user.create({
    data: { name, email, passwordHash: hashPassword(password) },
  });
  await startSession(user.id);
  revalidateAll();
  redirect(next);
}

export async function loginUser(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const next = safeNextPath(String(formData.get("next") ?? ""));

  const user = await prisma.user.findUnique({ where: { email } });
  // Verify against a dummy hash for unknown emails so response timing
  // doesn't reveal which addresses are registered.
  const valid = verifyPassword(password, user?.passwordHash ?? getDummyPasswordHash());
  if (!user || !valid) {
    return { error: "Incorrect email or password." };
  }

  await startSession(user.id);
  revalidateAll();
  redirect(next);
}

export async function logout(): Promise<void> {
  await endSession();
  revalidateAll();
  redirect("/");
}

// ---------------------------------------------------------------------------
// Subscriptions & notifications
// ---------------------------------------------------------------------------

async function subscribe(postId: string, userId: string) {
  await prisma.subscription.upsert({
    where: { postId_userId: { postId, userId } },
    update: {},
    create: { postId, userId },
  });
}

/** Notify everyone subscribed to a post, except the actor who caused it. */
async function notifySubscribers(
  postId: string,
  type: "STATUS_CHANGE" | "OFFICIAL_RESPONSE" | "NEW_COMMENT",
  message: string,
  exceptUserId?: string,
) {
  const subs = await prisma.subscription.findMany({
    where: { postId, ...(exceptUserId ? { userId: { not: exceptUserId } } : {}) },
    select: { userId: true },
  });
  if (subs.length === 0) return;
  await prisma.notification.createMany({
    data: subs.map((s) => ({ userId: s.userId, postId, type, message })),
  });
}

/** A post by id, but only if it belongs to the current subdomain's project. */
async function scopedPost(postId: string, projectId: string) {
  return prisma.post.findFirst({
    where: { id: postId, projectId },
    select: { id: true, title: true, pinned: true },
  });
}

export async function toggleSubscription(postId: string): Promise<{ subscribed: boolean } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "UNAUTHENTICATED" };
  const project = await getActiveProject();
  if (!project) return { error: "This post no longer exists." };

  const post = await scopedPost(postId, project.id);
  if (!post) return { error: "This post no longer exists." };

  const existing = await prisma.subscription.findUnique({
    where: { postId_userId: { postId, userId: user.id } },
  });
  if (existing) {
    await prisma.subscription.delete({ where: { id: existing.id } });
  } else {
    await subscribe(postId, user.id);
  }
  revalidateAll();
  return { subscribed: !existing };
}

export async function markAllNotificationsRead(): Promise<void> {
  const user = await requireUser();
  await prisma.notification.updateMany({
    where: { userId: user.id, readAt: null },
    data: { readAt: new Date() },
  });
  revalidateAll();
}

// ---------------------------------------------------------------------------
// Posts, votes, comments (signed-in users only)
// ---------------------------------------------------------------------------

export async function createPost(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to post feedback." };
  const project = await getActiveProject();
  if (!project) return { error: "Open a project to post feedback." };

  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const category = String(formData.get("category") ?? "");

  if (title.length < 4) return { error: "Give your post a short, descriptive title (at least 4 characters)." };
  if (title.length > 120) return { error: "Keep the title under 120 characters — details go in the description." };
  if (body.length < 10) return { error: "Add a few more details so the team can understand the request." };
  if (body.length > 5000) return { error: "Description is too long (max 5,000 characters)." };
  if (!isCategory(category)) return { error: "Pick a category for your post." };

  // Authors automatically upvote and subscribe to their own post.
  const post = await prisma.post.create({
    data: {
      title,
      body,
      category,
      projectId: project.id,
      authorId: user.id,
      voteCount: 1,
      votes: { create: { userId: user.id } },
      subscriptions: { create: { userId: user.id } },
    },
  });

  revalidateAll();
  redirect(`/posts/${post.id}`);
}

export async function toggleVote(postId: string): Promise<{ voted: boolean; count: number } | { error: string }> {
  const user = await getCurrentUser();
  if (!user) return { error: "UNAUTHENTICATED" };
  const project = await getActiveProject();
  if (!project) return { error: "This post no longer exists." };

  const post = await scopedPost(postId, project.id);
  if (!post) return { error: "This post no longer exists." };

  const existing = await prisma.vote.findUnique({
    where: { postId_userId: { postId, userId: user.id } },
  });

  const updated = existing
    ? await prisma.post.update({
        where: { id: postId },
        data: { voteCount: { decrement: 1 }, votes: { delete: { id: existing.id } } },
        select: { voteCount: true },
      })
    : await prisma.post.update({
        where: { id: postId },
        data: { voteCount: { increment: 1 }, votes: { create: { userId: user.id } } },
        select: { voteCount: true },
      });

  // Voters follow the posts they care about.
  if (!existing) await subscribe(postId, user.id);

  revalidateAll();
  return { voted: !existing, count: updated.voteCount };
}

export async function addComment(postId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Sign in to comment." };
  const project = await getActiveProject();
  if (!project) return { error: "This post no longer exists." };

  const body = String(formData.get("body") ?? "").trim();
  if (!body) return { error: "Write a comment first." };
  if (body.length > 3000) return { error: "Comment is too long (max 3,000 characters)." };

  const post = await scopedPost(postId, project.id);
  if (!post) return { error: "This post no longer exists." };

  // Admins of this project (super-admins included) comment with a team badge.
  const isTeam = await canAdminProject(user, project.id);
  await prisma.comment.create({
    data: { postId, body, authorId: user.id, isTeam },
  });
  await subscribe(postId, user.id);
  await notifySubscribers(
    postId,
    "NEW_COMMENT",
    `${isTeam ? `${user.name} (${SITE.name} team)` : user.name} commented on “${post.title}”`,
    user.id,
  );

  revalidateAll();
  return undefined;
}

// ---------------------------------------------------------------------------
// Admin: post triage (scoped to the active project)
// ---------------------------------------------------------------------------

export async function setPostStatus(postId: string, status: string): Promise<void> {
  const { project, user } = await requireActiveProjectAdmin();
  if (!isStatus(status)) throw new Error("Unknown status");
  const target = await scopedPost(postId, project.id);
  if (!target) throw new Error("Post not found");

  const post = await prisma.post.update({
    where: { id: postId },
    data: { status, shippedAt: status === "SHIPPED" ? new Date() : null },
    select: { title: true },
  });
  await notifySubscribers(
    postId,
    "STATUS_CHANGE",
    `“${post.title}” moved to ${STATUS_META[status].label}`,
    user.id,
  );
  revalidateAll();
}

export async function togglePinned(postId: string): Promise<void> {
  const { project } = await requireActiveProjectAdmin();
  const post = await scopedPost(postId, project.id);
  if (!post) throw new Error("Post not found");
  await prisma.post.update({ where: { id: postId }, data: { pinned: !post.pinned } });
  revalidateAll();
}

export async function setOfficialResponse(postId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const { project, user } = await requireActiveProjectAdmin();
  const target = await scopedPost(postId, project.id);
  if (!target) return { error: "Post not found." };

  const response = String(formData.get("response") ?? "").trim();
  const post = await prisma.post.update({
    where: { id: postId },
    data: { officialResponse: response || null },
    select: { title: true },
  });
  if (response) {
    await notifySubscribers(
      postId,
      "OFFICIAL_RESPONSE",
      `The ${SITE.name} team responded to “${post.title}”`,
      user.id,
    );
  }
  revalidateAll();
  return undefined;
}

export async function deletePost(postId: string): Promise<void> {
  const { project } = await requireActiveProjectAdmin();
  const post = await scopedPost(postId, project.id);
  if (!post) throw new Error("Post not found");
  await prisma.post.delete({ where: { id: postId } });
  revalidateAll();
  redirect("/");
}

export async function deleteComment(commentId: string): Promise<void> {
  const { project } = await requireActiveProjectAdmin();
  const comment = await prisma.comment.findFirst({
    where: { id: commentId, post: { projectId: project.id } },
    select: { id: true },
  });
  if (!comment) throw new Error("Comment not found");
  await prisma.comment.delete({ where: { id: commentId } });
  revalidateAll();
}

// ---------------------------------------------------------------------------
// Admin: changelog (scoped to the active project)
// ---------------------------------------------------------------------------

export async function saveChangelogEntry(_prev: FormState, formData: FormData): Promise<FormState> {
  const { project } = await requireActiveProjectAdmin();

  const id = String(formData.get("id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const labels = parseLabels(formData.getAll("labels").map(String).join(","));
  const published = formData.get("published") === "on";
  const publishedAtRaw = String(formData.get("publishedAt") ?? "");
  const publishedAt = publishedAtRaw ? new Date(publishedAtRaw) : new Date();

  if (title.length < 3) return { error: "Give the entry a title." };
  if (body.length < 10) return { error: "Write a few details about what changed." };
  if (labels.length === 0) return { error: "Pick at least one label (New / Improved / Fixed)." };
  if (isNaN(publishedAt.getTime())) return { error: "Invalid publish date." };

  const data = { title, body, labels: labels.join(","), published, publishedAt };
  if (id) {
    const existing = await prisma.changelogEntry.findFirst({
      where: { id, projectId: project.id },
      select: { id: true },
    });
    if (!existing) return { error: "Entry not found." };
    await prisma.changelogEntry.update({ where: { id }, data });
  } else {
    await prisma.changelogEntry.create({ data: { ...data, projectId: project.id } });
  }

  revalidateAll();
  redirect("/admin/changelog");
}

export async function deleteChangelogEntry(id: string): Promise<void> {
  const { project } = await requireActiveProjectAdmin();
  const entry = await prisma.changelogEntry.findFirst({
    where: { id, projectId: project.id },
    select: { id: true },
  });
  if (!entry) throw new Error("Entry not found");
  await prisma.changelogEntry.delete({ where: { id } });
  revalidateAll();
  redirect("/admin/changelog");
}

/** One draft entry covering every shipped post in the active project not yet in the changelog. */
export async function generateReleaseNoteDrafts(): Promise<{ entries: number; posts: number }> {
  const { project } = await requireActiveProjectAdmin();
  const entries = await generateReleaseNotes({ projectId: project.id, publish: false });
  if (entries.length > 0) revalidateAll();
  return { entries: entries.length, posts: entries.reduce((sum, e) => sum + e.postCount, 0) };
}

// ---------------------------------------------------------------------------
// Super-admin: projects & per-project admins
// ---------------------------------------------------------------------------

export async function createProject(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireSuperAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const tagline = String(formData.get("tagline") ?? "").trim();
  const slugResult = validateSlug(String(formData.get("slug") ?? ""));

  if (name.length < 2) return { error: "Give the project a name." };
  if (name.length > 60) return { error: "Keep the project name under 60 characters." };
  if (!slugResult.ok) return { error: slugResult.error };

  const existing = await prisma.project.findUnique({ where: { slug: slugResult.slug } });
  if (existing) return { error: `The slug “${slugResult.slug}” is already taken.` };

  await prisma.project.create({
    data: { slug: slugResult.slug, name, tagline: tagline || null },
  });
  revalidateAll();
  redirect("/admin/projects");
}

export async function updateProject(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireSuperAdmin();
  const id = String(formData.get("id") ?? "");
  const name = String(formData.get("name") ?? "").trim();
  const tagline = String(formData.get("tagline") ?? "").trim();
  const archived = formData.get("archived") === "on";
  const slugResult = validateSlug(String(formData.get("slug") ?? ""));

  if (!id) return { error: "Missing project." };
  if (name.length < 2) return { error: "Give the project a name." };
  if (name.length > 60) return { error: "Keep the project name under 60 characters." };
  if (!slugResult.ok) return { error: slugResult.error };

  const clash = await prisma.project.findFirst({
    where: { slug: slugResult.slug, NOT: { id } },
    select: { id: true },
  });
  if (clash) return { error: `The slug “${slugResult.slug}” is already taken.` };

  await prisma.project.update({
    where: { id },
    data: { slug: slugResult.slug, name, tagline: tagline || null, archived },
  });
  revalidateAll();
  redirect("/admin/projects");
}

export async function addProjectAdmin(projectId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireSuperAdmin();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!isValidEmail(email)) return { error: "Enter a valid email address." };

  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) return { error: "No account with that email — they need to register first." };

  await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId, userId: user.id } },
    update: {},
    create: { projectId, userId: user.id },
  });
  revalidateAll();
  return undefined;
}

export async function removeProjectMember(memberId: string): Promise<void> {
  await requireSuperAdmin();
  await prisma.projectMember.delete({ where: { id: memberId } });
  revalidateAll();
}
