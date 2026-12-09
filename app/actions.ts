"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createProject, deleteProject } from "@/projects/registry";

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

export async function deleteProjectAction(form: FormData) {
  deleteProject(String(form.get("id") ?? ""));
  revalidatePath("/");
  redirect("/");
}
