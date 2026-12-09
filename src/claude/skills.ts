/**
 * Claude Code skills shipped with the panel (spec §19), in claude/skills/<name>/SKILL.md.
 * Installing copies them into the PM's Claude Code skills folder (~/.claude/skills), on the PM's click only.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const SKILLS = ["pm-panel-connect", "pm-panel-guide", "pm-panel-customize"] as const;

export function shippedSkillsDir() {
  return path.join(process.cwd(), "claude", "skills");
}

export function userSkillsDir() {
  return process.env.CLAUDE_SKILLS_DIR || path.join(os.homedir(), ".claude", "skills");
}

export type SkillState = { name: string; installed: boolean; current: boolean };

export function skillStates(): SkillState[] {
  return SKILLS.map((name) => {
    const src = path.join(shippedSkillsDir(), name, "SKILL.md");
    const dst = path.join(userSkillsDir(), name, "SKILL.md");
    const installed = fs.existsSync(dst);
    const current = installed && fs.existsSync(src) && fs.readFileSync(src, "utf8") === fs.readFileSync(dst, "utf8");
    return { name, installed, current };
  });
}

/** Copies (or updates) every shipped skill. Other skills in the folder are never touched. */
export function installSkills(): { dir: string; installed: string[] } {
  const dir = userSkillsDir();
  for (const name of SKILLS) {
    const src = path.join(shippedSkillsDir(), name);
    if (!fs.existsSync(src)) throw new Error(`The panel is missing its ${name} skill files.`);
    fs.cpSync(src, path.join(dir, name), { recursive: true, force: true });
  }
  return { dir, installed: [...SKILLS] };
}
