"use client";

import { useActionState, useState, useTransition } from "react";
import {
  addProjectAdmin,
  createProject,
  removeProjectMember,
  updateProject,
  type FormState,
} from "@/lib/actions";

type Member = { id: string; userName: string; userEmail: string };
type AdminProject = {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  archived: boolean;
  postCount: number;
  url: string;
  members: Member[];
};

const inputClass =
  "w-full rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-100";

function ErrorNote({ state }: { state: FormState }) {
  if (!state?.error) return null;
  return (
    <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200">{state.error}</p>
  );
}

function CreateProjectForm() {
  const [state, formAction, isPending] = useActionState<FormState, FormData>(createProject, undefined);

  return (
    <form action={formAction} className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-stone-900">New project</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="np-name" className="mb-1 block text-sm font-medium text-stone-700">
            Name
          </label>
          <input id="np-name" name="name" required maxLength={60} placeholder="Acme App" className={inputClass} />
        </div>
        <div>
          <label htmlFor="np-slug" className="mb-1 block text-sm font-medium text-stone-700">
            Slug <span className="font-normal text-stone-400">(= subdomain)</span>
          </label>
          <input
            id="np-slug"
            name="slug"
            required
            maxLength={40}
            placeholder="acme"
            pattern="[a-z0-9-]+"
            className={`${inputClass} font-mono`}
          />
        </div>
      </div>
      <div>
        <label htmlFor="np-tagline" className="mb-1 block text-sm font-medium text-stone-700">
          Tagline <span className="font-normal text-stone-400">(optional)</span>
        </label>
        <input id="np-tagline" name="tagline" maxLength={140} placeholder="What this project is about" className={inputClass} />
      </div>
      <ErrorNote state={state} />
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={isPending}
          className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60"
        >
          {isPending ? "Creating…" : "Create project"}
        </button>
      </div>
    </form>
  );
}

function AddAdminForm({ projectId }: { projectId: string }) {
  const [state, formAction, isPending] = useActionState<FormState, FormData>(
    addProjectAdmin.bind(null, projectId),
    undefined,
  );
  return (
    <form action={formAction} className="mt-3 space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[200px] flex-1">
          <label className="mb-1 block text-xs font-medium text-stone-500">Add admin by email</label>
          <input name="email" type="email" required placeholder="teammate@example.com" className={inputClass} />
        </div>
        <button
          type="submit"
          disabled={isPending}
          className="rounded-xl border border-stone-200 bg-white px-3.5 py-2.5 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
        >
          {isPending ? "Adding…" : "Add"}
        </button>
      </div>
      <ErrorNote state={state} />
    </form>
  );
}

function MemberRow({ member }: { member: Member }) {
  const [isPending, startTransition] = useTransition();
  return (
    <li className={`flex items-center justify-between gap-3 rounded-lg bg-stone-50 px-3 py-2 ${isPending ? "opacity-60" : ""}`}>
      <span className="min-w-0 truncate text-sm text-stone-700">
        {member.userName} <span className="text-stone-400">· {member.userEmail}</span>
      </span>
      <button
        type="button"
        disabled={isPending}
        onClick={() => startTransition(() => removeProjectMember(member.id))}
        className="shrink-0 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50"
      >
        Remove
      </button>
    </li>
  );
}

function ProjectEditor({ project }: { project: AdminProject }) {
  const [state, formAction, isPending] = useActionState<FormState, FormData>(updateProject, undefined);
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-semibold text-stone-900">
            {project.name}
            {project.archived && (
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-500 ring-1 ring-inset ring-stone-200">
                Archived
              </span>
            )}
          </h3>
          <p className="mt-0.5 text-xs text-stone-400">
            <a href={project.url} className="font-mono text-violet-700 hover:underline">
              {project.slug}
            </a>{" "}
            · {project.postCount} {project.postCount === 1 ? "post" : "posts"} · {project.members.length} admin
            {project.members.length === 1 ? "" : "s"}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-sm font-medium text-stone-600 hover:bg-stone-50"
        >
          {open ? "Close" : "Edit"}
        </button>
      </div>

      {open && (
        <div className="mt-4 space-y-4 border-t border-stone-100 pt-4">
          <form action={formAction} className="space-y-3">
            <input type="hidden" name="id" value={project.id} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Name</label>
                <input name="name" required maxLength={60} defaultValue={project.name} className={inputClass} />
              </div>
              <div>
                <label className="mb-1 block text-sm font-medium text-stone-700">Slug</label>
                <input
                  name="slug"
                  required
                  maxLength={40}
                  defaultValue={project.slug}
                  pattern="[a-z0-9-]+"
                  className={`${inputClass} font-mono`}
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium text-stone-700">Tagline</label>
              <input name="tagline" maxLength={140} defaultValue={project.tagline ?? ""} className={inputClass} />
            </div>
            <label className="flex items-center gap-2 text-sm text-stone-700">
              <input
                type="checkbox"
                name="archived"
                defaultChecked={project.archived}
                className="h-4 w-4 rounded border-stone-300 accent-violet-600"
              />
              Archived <span className="text-stone-400">(hidden from the index; subdomain stops resolving)</span>
            </label>
            <ErrorNote state={state} />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isPending}
                className="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60"
              >
                {isPending ? "Saving…" : "Save changes"}
              </button>
            </div>
          </form>

          <div>
            <h4 className="text-sm font-semibold text-stone-900">Project admins</h4>
            {project.members.length === 0 ? (
              <p className="mt-1 text-xs text-stone-400">
                No per-project admins yet — super-admins can always manage this project.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {project.members.map((m) => (
                  <MemberRow key={m.id} member={m} />
                ))}
              </ul>
            )}
            <AddAdminForm projectId={project.id} />
          </div>
        </div>
      )}
    </div>
  );
}

export function ProjectsAdmin({ projects }: { projects: AdminProject[] }) {
  return (
    <div className="space-y-4">
      <CreateProjectForm />
      {projects.map((p) => (
        <ProjectEditor key={p.id} project={p} />
      ))}
    </div>
  );
}
