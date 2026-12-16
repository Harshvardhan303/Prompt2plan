import { z } from "zod";
import { TaskSchema } from "../schemas/planSchemas.js";
import { schedulePlanDeterministically } from "./scheduler.js";

const AIReplanOutputSchema = z.object({
  summary: z.string().trim().min(1),
  changeSummary: z.string().trim().min(1),
  remainingTasks: z.array(TaskSchema)
});

function buildReplanPrompt({ constraints, currentPlan, incompleteTasks, dueRevisions, currentDayIndex }) {
  return `You are Prompt2Plan's adaptive replanning engine.

ORIGINAL GOAL & CONSTRAINTS
- Goal: ${constraints.title}
- Deadline (days): ${constraints.deadlineDays}
- Current Day Index: ${currentDayIndex}
- Remaining Days: ${Math.max(1, constraints.deadlineDays - currentDayIndex + 1)}
- Daily Capacity: ${Math.round(constraints.hoursPerDay * 60)} minutes/day
- Unavailable Days: ${(constraints.unavailableDays || []).join(", ") || "None"}
- Restrictions: ${constraints.restrictions || "None"}

INCOMPLETE & MISSED TASKS TO RESCHEDULE
${JSON.stringify(incompleteTasks)}

DUE TOPIC REVISIONS
${JSON.stringify(dueRevisions)}

RULES
1. Do NOT include already completed tasks in remainingTasks (they are preserved separately).
2. Keep existing task IDs for tasks that are retained/rescheduled.
3. Reset any "missed" task status to "pending" and assign realistic dayIndex >= ${currentDayIndex}.
4. Preserve prerequisiteIds and keep specific topic details.
5. Compress or prioritize realistically if remaining time is tight.
6. Return ONLY valid JSON:
{
  "summary": "updated plan summary",
  "changeSummary": "concise explanation of what changed and why",
  "remainingTasks": [ ...Task objects... ]
}`;
}

export async function adaptiveReplan({
  constraints,
  currentPlan,
  dueRevisions = [],
  currentDayIndex = 1,
  aiProvider,
  useDemo = false
}) {
  const milestones = currentPlan.milestones || [];
  const allTasks = milestones.flatMap(m =>
    (m.tasks || []).map(t => ({ ...t, _milestoneId: m.id }))
  );

  const completedTasks = allTasks.filter(t => t.status === "completed");
  const incompleteTasks = allTasks.filter(t => t.status !== "completed");
  const missedCount = incompleteTasks.filter(t => t.status === "missed").length;

  let revisedIncomplete = incompleteTasks.map(t => ({
    ...t,
    status: "pending",
    dayIndex: Math.max(currentDayIndex, Number(t.dayIndex || currentDayIndex))
  }));

  let mode = "demo";
  let changeSummary = `Rescheduled ${missedCount} missed and ${incompleteTasks.length - missedCount} pending task(s) from day ${currentDayIndex} onward while preserving ${completedTasks.length} completed task(s).`;
  let summary = currentPlan.summary;

  if (!useDemo && aiProvider?.isConfigured() && incompleteTasks.length > 0) {
    const aiResult = await aiProvider.generateStructuredJson({
      systemInstruction:
        "You are an adaptive learning planner. Return ONLY valid JSON matching the requested schema.",
      userPrompt: buildReplanPrompt({
        constraints,
        currentPlan,
        incompleteTasks,
        dueRevisions,
        currentDayIndex
      }),
      schema: AIReplanOutputSchema,
      maxOutputTokens: 4096,
      temperature: 0.2,
      maxRetries: 1
    });

    mode = "live";
    summary = aiResult.summary;
    changeSummary = aiResult.changeSummary;

    const originalMilestoneByTaskId = new Map(allTasks.map(t => [t.id, t._milestoneId]));
    const completedIds = new Set(completedTasks.map(t => t.id));

    // Never recreate completed tasks as pending
    revisedIncomplete = aiResult.remainingTasks
      .filter(t => !completedIds.has(t.id))
      .map(t => ({
        ...t,
        status: t.status === "completed" ? "pending" : t.status,
        _milestoneId: originalMilestoneByTaskId.get(t.id) || milestones[0]?.id || "ms-1"
      }));
  }

  if (dueRevisions.length > 0) {
    changeSummary += ` Included ${dueRevisions.length} due revision session(s).`;
  }

  // Reconstruct milestones with completed tasks preserved + revised incomplete tasks
  const tasksByMilestone = new Map(milestones.map(m => [m.id, []]));
  for (const t of completedTasks) {
    const bucket = tasksByMilestone.get(t._milestoneId) || tasksByMilestone.get(milestones[0]?.id);
    if (bucket) bucket.push(t);
  }
  for (const t of revisedIncomplete) {
    const bucket = tasksByMilestone.get(t._milestoneId) || tasksByMilestone.get(milestones[0]?.id);
    if (bucket) bucket.push(t);
  }

  const candidatePlan = {
    ...currentPlan,
    summary,
    milestones: milestones.map(m => ({
      ...m,
      tasks: (tasksByMilestone.get(m.id) || []).map(({ _milestoneId, ...rest }) => rest)
    }))
  };

  // Enforce deterministic constraints (daily workload, unavailable days, prerequisites, due revisions)
  const { scheduledPlan, feasibility, dayLoad } = schedulePlanDeterministically(
    candidatePlan,
    constraints,
    { dueRevisions, startDayIndex: currentDayIndex }
  );

  const nextVersion = Number(currentPlan.version || 1) + 1;
  const versionEntry = {
    version: nextVersion,
    createdAt: new Date().toISOString(),
    changeSummary,
    feasible: feasibility.feasible
  };

  return {
    plan: {
      ...scheduledPlan,
      version: nextVersion,
      updatedAt: new Date().toISOString(),
      versions: [...(currentPlan.versions || []), versionEntry]
    },
    feasibility,
    dayLoad,
    changeSummary,
    mode
  };
}
