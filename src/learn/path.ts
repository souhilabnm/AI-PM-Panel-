/**
 * The learner's path (spec §19): connect → traces → review → failure tags → judge → calibrate → test set → test run.
 * One source for the Overview checklist and for Claude Code's guide skill (GET /api/p/<id>/status).
 * Each step says what is done, what to do next, and why it matters, in plain words.
 */
import { projectRaw } from "@/db/project-db";
import { activeProfile, activePrompt } from "@/profile/store";
import { judgeSettings } from "@/evals/judge";
import { testSets } from "@/runs/testsets";
import { getProject } from "@/projects/registry";
import { loadCustom } from "@/custom/store";

export type Step = { id: string; title: string; done: boolean; page: string; now: string; why: string };

export type ProjectStatus = {
  project: { id: string; name: string; description: string };
  agent: { name: string | null; type: string | null; hasPrompt: boolean; models: string[]; endpoint: string | null; guardrails: number };
  counts: { conversations: number; testConversations: number; reviewed: number; passed: number; failed: number; failedWithoutTag: number; tags: number; criteria: number; activeCriteria: number; calibrated: number; judged: number; testSets: number; testRuns: number };
  topTags: { name: string; count: number }[];
  steps: Step[];
  next: Step | null;
};

const REVIEW_TARGET = 20;

export function projectStatus(projectId: string): ProjectStatus {
  const db = projectRaw(projectId);
  const one = (q: string) => Number((db.prepare(q).get() as { n: number } | undefined)?.n ?? 0);
  const p = getProject(projectId)!;
  const prof = activeProfile(projectId)?.profile ?? null;
  const prompt = activePrompt(projectId);

  const conversations = one(`SELECT COUNT(*) AS n FROM traces WHERE kind = 'conversation'`);
  const testConversations = one(`SELECT COUNT(*) AS n FROM traces WHERE kind = 'test'`);
  const reviewed = one(`SELECT COUNT(*) AS n FROM annotations a JOIN traces t ON t.id = a.trace_id WHERE a.label IS NOT NULL AND t.kind = 'conversation'`);
  const passed = one(`SELECT COUNT(*) AS n FROM annotations a JOIN traces t ON t.id = a.trace_id WHERE a.label = 'pass' AND t.kind = 'conversation'`);
  const failed = one(`SELECT COUNT(*) AS n FROM annotations a JOIN traces t ON t.id = a.trace_id WHERE a.label = 'fail' AND t.kind = 'conversation'`);
  const failedWithoutTag = one(`SELECT COUNT(*) AS n FROM annotations WHERE label = 'fail' AND (tags IS NULL OR tags = '[]')`);
  const tags = one(`SELECT COUNT(*) AS n FROM failure_tags`);
  const criteria = one(`SELECT COUNT(*) AS n FROM judge_criteria`);
  const activeCriteria = one(`SELECT COUNT(*) AS n FROM judge_criteria WHERE active = 1`);
  const calibrated = one(`SELECT COUNT(*) AS n FROM judge_criteria WHERE agreement IS NOT NULL`);
  const judged = one(`SELECT COUNT(DISTINCT trace_id) AS n FROM eval_results`);
  const testRuns = one(`SELECT COUNT(*) AS n FROM eval_runs WHERE customer IN ('script', 'simulated')`);
  const sets = testSets(projectId).length;
  const topTags = (db.prepare(`SELECT j.value AS name, COUNT(*) AS count FROM annotations a, json_each(a.tags) j WHERE a.label = 'fail' GROUP BY j.value ORDER BY count DESC LIMIT 5`).all() as { name: string; count: number }[]);
  const judgeModel = judgeSettings(projectId).model;
  const word = loadCustom(projectId).panel.terms?.conversations ?? (prof?.agent_type === "grader" ? "graded answers" : "conversations");

  const steps: Step[] = [
    { id: "connect", title: "Connect your agent", done: !!prof && !!prompt, page: "connect",
      now: !prof ? "Scan your agent's code on the Connect page, or ask Claude Code to connect it." : "Add the system prompt: most checks read it.",
      why: "The panel can only judge your agent against what it is meant to do: its prompt, rules and models." },
    { id: "traces", title: "Bring in real traces", done: conversations > 0, page: "import",
      now: "Import trace or log files, point your agent's tracing at the panel, or run a test set to create some.",
      why: "Evals start from what your agent really did, not from what you think it does." },
    { id: "review", title: `Review ${REVIEW_TARGET} ${word} yourself`, done: reviewed >= Math.min(REVIEW_TARGET, Math.max(conversations, 1)), page: "review",
      now: `${reviewed} reviewed so far. Read each one and mark it pass or fail; when it fails, say why in your own words.`,
      why: "This is error analysis: you find the real failures before writing any eval. Your reviews also become the answers the judge is checked against." },
    { id: "tags", title: "Group failures into tags", done: failed > 0 && failedWithoutTag === 0 && tags > 0, page: "review",
      now: failed === 0 ? "No failures marked yet — keep reviewing until you find some." : `${failedWithoutTag} failed ${word} have no tag yet. Give each failure a short tag such as "wrong grade" or "ignored rubric".`,
      why: "Counting tags shows which failure is most common: that is the one worth an eval first." },
    { id: "judge", title: "Write judge criteria for your top failures", done: activeCriteria > 0 && !!judgeModel, page: "judge",
      now: !judgeModel ? "Choose the judge's provider and model (your choice, your key), then add a criterion for your most common tag." : "Turn on at least one criterion that tests your most common failure.",
      why: "A judge criterion is an eval: it checks every conversation for one failure, so you do not have to read them all." },
    { id: "calibrate", title: "Check the judge agrees with you", done: calibrated > 0, page: "judge",
      now: "Run calibration: the panel compares the judge's verdicts with your own reviews.",
      why: "A judge you have not checked can be confidently wrong. Trust it only when it agrees with you most of the time." },
    { id: "testset", title: "Build a golden test set", done: sets > 0, page: "runs",
      now: prof?.agent_type === "grader" ? "Upload a CSV of student answers with the grade a teacher would give (expected_outcome)." : "Upload a CSV of test cases: the messages to send and the expected outcome.",
      why: "A fixed set of cases with known good answers lets you compare versions of your agent fairly." },
    { id: "run", title: "Run the test set after each change", done: testRuns > 0, page: "runs",
      now: prof?.endpoint ? "Run the set against your agent, with the judge on." : "Add your agent's address (endpoint) to the profile, then run the set.",
      why: "This closes the loop: change the prompt or model, re-run, and see if the failures went down without new ones."  },
  ];

  return {
    project: { id: p.id, name: p.name, description: p.description },
    agent: { name: prof?.name ?? null, type: prof?.agent_type ?? null, hasPrompt: !!prompt, models: (prof?.models ?? []).map((m) => m.id), endpoint: prof?.endpoint?.url ?? null, guardrails: prof?.guardrails?.length ?? 0 },
    counts: { conversations, testConversations, reviewed, passed, failed, failedWithoutTag, tags, criteria, activeCriteria, calibrated, judged, testSets: sets, testRuns },
    topTags,
    steps,
    next: steps.find((s) => !s.done) ?? null,
  };
}
