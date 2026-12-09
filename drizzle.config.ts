import { defineConfig } from "drizzle-kit";

// Schema of one project's database (data/projects/<id>/project.sqlite).
export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/project-schema.ts",
  out: "./drizzle",
});
