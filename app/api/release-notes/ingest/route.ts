import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { isAuthorizedBearer } from "@/lib/api-auth";
import { formatDate } from "@/lib/format";
import { parseLabels } from "@/lib/types";
import { parseFeedbackTrailers, shipCoveredPosts } from "@/lib/release-notes";

/**
 * Accepts release notes written outside the hub — typically by an AI agent
 * running in an app repo's CI on each release (see
 * examples/app-repo-release-notes.yml). Creates a changelog entry for the
 * target project (draft by default, for review at /admin/changelog) and marks
 * any feedback posts referenced by `Fixes-Feedback:` trailers in the submitted
 * git log as Shipped — notifying subscribers and covering the posts with this
 * entry.
 *
 *   POST /api/release-notes/ingest
 *   Authorization: Bearer $RELEASE_NOTES_SECRET
 *   {
 *     "projectSlug": "mobile",    // required — the project's slug (= subdomain)
 *     "version": "2.9.0",         // optional — used in the default title
 *     "title": "…",               // optional
 *     "body": "### Fixed\n- …",   // required — markdown release notes
 *     "labels": ["NEW","FIXED"],  // optional — defaults to ["NEW"]
 *     "publish": false,           // optional — default false (draft)
 *     "gitLog": "…",              // optional — scanned for Fixes-Feedback: trailers
 *     "shippedPostIds": ["…"]     // optional — explicit post ids to mark Shipped
 *   }
 */

const MAX_BODY_LENGTH = 50_000;

export async function POST(request: Request) {
  const secret = process.env.RELEASE_NOTES_SECRET;
  if (!secret) {
    return Response.json(
      { error: "Set RELEASE_NOTES_SECRET to enable this endpoint." },
      { status: 503 },
    );
  }
  if (!isAuthorizedBearer(request, secret)) {
    return Response.json({ error: "Invalid or missing bearer token." }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const projectSlug = (payload.projectSlug == null ? "" : String(payload.projectSlug)).trim().toLowerCase();
  if (!projectSlug) {
    return Response.json({ error: "projectSlug is required (the project's slug / subdomain)." }, { status: 400 });
  }
  const project = await prisma.project.findFirst({
    where: { slug: projectSlug, archived: false },
    select: { id: true, name: true },
  });
  if (!project) {
    const available = await prisma.project.findMany({
      where: { archived: false },
      select: { slug: true },
      orderBy: { slug: "asc" },
    });
    return Response.json(
      {
        error: `Unknown projectSlug "${projectSlug}" — use one of: ${available.map((p) => p.slug).join(", ") || "(none yet — create one at /admin/projects)"}.`,
      },
      { status: 400 },
    );
  }

  const body = typeof payload.body === "string" ? payload.body.trim() : "";
  if (body.length < 10) {
    return Response.json({ error: "body is required (markdown release notes, at least 10 characters)." }, { status: 400 });
  }
  if (body.length > MAX_BODY_LENGTH) {
    return Response.json({ error: `body is too long (max ${MAX_BODY_LENGTH} characters).` }, { status: 400 });
  }

  const labelsRaw = Array.isArray(payload.labels) ? payload.labels.join(",") : String(payload.labels ?? "");
  const labels = parseLabels(labelsRaw);

  const version = typeof payload.version === "string" ? payload.version.trim() : "";
  const name = project.name;
  const now = new Date();
  const title =
    (typeof payload.title === "string" && payload.title.trim()) ||
    (version ? `${name} ${version} — release notes` : `${name} release notes — ${formatDate(now)}`);

  const explicitIds = Array.isArray(payload.shippedPostIds) ? payload.shippedPostIds.map(String) : [];
  const trailerIds = typeof payload.gitLog === "string" ? parseFeedbackTrailers(payload.gitLog) : [];

  const entry = await prisma.changelogEntry.create({
    data: {
      title: title.slice(0, 140),
      body,
      labels: (labels.length > 0 ? labels : ["NEW"]).join(","),
      projectId: project.id,
      published: payload.publish === true,
      publishedAt: now,
    },
  });
  const shippedPosts = await shipCoveredPosts([...explicitIds, ...trailerIds], entry.id, project.id);

  revalidatePath("/", "layout");

  return Response.json(
    {
      entry: { id: entry.id, title: entry.title, projectSlug, published: entry.published },
      shippedPosts,
    },
    { status: 201 },
  );
}
