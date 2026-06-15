/**
 * Site-wide defaults for the Slikk feedback hub.
 *
 * Projects (the boards, roadmaps and changelogs) are now data-driven — each
 * lives on its own subdomain and is managed by a super-admin under
 * `/admin/projects`, so there's no static list to edit here. `SITE` holds the
 * shared branding shown on the project index and as the fallback for a
 * project's own name/tagline.
 */

export const SITE = {
  name: "Slikk",
  title: "Slikk Feedback Hub",
  tagline: "A clearer path from feedback to ship",
  heroTitle: "What should we build next?",
  heroSubtitle:
    "Suggest new features, request improvements, and vote on the ideas you want most. Search before you post — every request is read by the team, and we build the ones you upvote.",
  contactEmail: "feedback@slikk.app",
} as const;

/** Tailwind chip palette, picked deterministically from a project slug. */
const PROJECT_CHIP_CLASSES = [
  "bg-sky-50 text-sky-700 ring-sky-200",
  "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "bg-orange-50 text-orange-700 ring-orange-200",
  "bg-violet-50 text-violet-700 ring-violet-200",
  "bg-rose-50 text-rose-700 ring-rose-200",
  "bg-amber-50 text-amber-700 ring-amber-200",
  "bg-teal-50 text-teal-700 ring-teal-200",
];

export function projectChipClass(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i++) hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  return PROJECT_CHIP_CLASSES[hash % PROJECT_CHIP_CLASSES.length];
}
