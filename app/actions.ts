"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createProject, deleteProject, getProject } from "@/projects/registry";

export type FormState = { error?: string; values?: Record<string, string> };

export async function createProjectAction(_prev: FormState, form: FormData): Promise<FormState> {
  const values = {
    name: String(form.get("name") ?? ""),
    description: String(form.get("description") ?? ""),
    timezone: String(form.get("timezone") ?? ""),
    start: String(form.get("start") ?? ""),
  };
  let id: string;
  try {
    id = createProject({ name: values.name, description: values.description, timezone: values.timezone }).id;
  } catch (e) {
    if (e instanceof z.ZodError) return { error: e.issues[0]?.message ?? "Check the form", values };
    throw e;
  }
  revalidatePath("/");
  // The wizard's "how do you want to start" choice decides the first page.
  const first = values.start === "connect" ? "/connect" : values.start === "import" ? "/import" : "";
  redirect(`/p/${id}${first}`);
}

/** Deletes a project once the PM has typed its exact name (checked here too, not only in the form). */
export async function deleteProjectAction(_prev: FormState, form: FormData): Promise<FormState> {
  const project = getProject(String(form.get("id") ?? ""));
  if (!project) return { error: "This project no longer exists." };
  if (String(form.get("confirm") ?? "").trim() !== project.name.trim()) return { error: `Type the project's name, ${project.name}, to delete it.` };
  try {
    deleteProject(project.id);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The project could not be deleted." };
  }
  revalidatePath("/");
  redirect("/");
}
