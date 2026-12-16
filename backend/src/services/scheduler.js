const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * Compute which day indices (1..deadlineDays) are available for study
 * based on availableDaysPerWeek and explicit unavailableDays.
 */
export function getAvailableDayIndices(constraints) {
  const deadlineDays = Math.max(1, Number(constraints.deadlineDays || 14));
  const maxDaysPerWeek = Math.min(7, Math.max(1, Number(constraints.availableDaysPerWeek || 7)));
  const unavailableSet = new Set(
    (constraints.unavailableDays || []).map(d => String(d).trim().toLowerCase())
  );

  // Also check restrictions string for "no study on <weekday>"
  const restrictions = String(constraints.restrictions || "");
  for (const day of WEEKDAYS) {
    if (new RegExp(`no\\s+study\\s+(?:on\\s+)?${day}s?|off\\s+(?:on\\s+)?${day}s?`, "i").test(restrictions)) {
      unavailableSet.add(day.toLowerCase());
    }
  }

  const available = [];
  for (let d = 1; d <= deadlineDays; d++) {
    const weekday = WEEKDAYS[(d - 1) % 7].toLowerCase();
    const weekOffset = (d - 1) % 7;
    if (unavailableSet.has(weekday)) continue;
    // Enforce availableDaysPerWeek if fewer than 7 days are available and unavailableSet didn't already trim enough
    const weekIndex = Math.floor((d - 1) / 7);
    const daysAlreadyInWeek = available.filter(idx => Math.floor((idx - 1) / 7) === weekIndex).length;
    if (daysAlreadyInWeek >= maxDaysPerWeek) continue;
    if (weekOffset < 7) available.push(d);
  }
  return available;
}

/**
 * Topologically sort tasks by prerequisiteIds while preserving relative order.
 */
export function sortTasksTopologically(tasks) {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];

  function visit(task) {
    if (visited.has(task.id)) return;
    if (visiting.has(task.id)) return; // Guard against cycles
    visiting.add(task.id);
    for (const prereqId of task.prerequisiteIds || []) {
      const prereq = byId.get(prereqId);
      if (prereq) visit(prereq);
    }
    visiting.delete(task.id);
    visited.add(task.id);
    ordered.push(task);
  }

  for (const t of tasks) visit(t);
  return ordered;
}

/**
 * Deterministic Scheduling Engine.
 * Separates WHAT needs to be done (AI) from WHEN it can realistically be done.
 * Never silently exceeds dailyMinutes or mutates user constraints.
 */
export function schedulePlanDeterministically(plan, constraints, { dueRevisions = [], startDayIndex = 1 } = {}) {
  const rawDailyMinutes = Math.round(Number(constraints.hoursPerDay || 2) * 60);
  // Reserve small break/buffer if breakPreferences mentions breaks and daily capacity allows
  const hasBreakPref = Boolean(constraints.breakPreferences && !/none/i.test(constraints.breakPreferences));
  const bufferMinutes = hasBreakPref && rawDailyMinutes >= 60 ? Math.min(15, Math.floor(rawDailyMinutes * 0.1)) : 0;
  const effectiveDailyMinutes = Math.max(15, rawDailyMinutes - bufferMinutes);

  const availableDays = getAvailableDayIndices(constraints).filter(d => d >= startDayIndex);
  const totalAvailableMinutes = availableDays.length * effectiveDailyMinutes;

  // Flatten tasks with milestone metadata
  const allTasks = [];
  for (const m of plan.milestones || []) {
    for (const t of m.tasks || []) {
      allTasks.push({ ...t, _milestoneId: m.id });
    }
  }

  // Convert due revisions into revision tasks if not already present
  const existingRevisionTopicIds = new Set(
    allTasks.filter(t => t.revisionTopicId).map(t => t.revisionTopicId)
  );
  const revisionTasks = (dueRevisions || [])
    .filter(r => !existingRevisionTopicIds.has(r.topicId))
    .map((r, idx) => ({
      id: `rev-${r.topicId}-${idx + 1}`,
      title: `Revision: ${r.topicName}`,
      description: `Spaced repetition recall & review for ${r.topicName}.`,
      dayIndex: startDayIndex,
      durationMinutes: Math.min(25, effectiveDailyMinutes),
      priority: "high",
      difficulty: "beginner",
      category: "revision",
      prerequisiteIds: r.sourceTaskId ? [r.sourceTaskId] : [],
      instructions: ["Attempt active recall without notes first.", "Review weak areas."],
      practiceActivity: `Complete active recall questions for ${r.topicName}.`,
      deliverable: "Completed recall session",
      successCriteria: ["Score >= 80% on recall questions"],
      topics: [r.topicName],
      status: "pending",
      revisionTopicId: r.topicId,
      _milestoneId: plan.milestones?.[0]?.id || "ms-revisions"
    }));

  const completedTasks = allTasks.filter(t => t.status === "completed");
  const pendingTasks = sortTasksTopologically([
    ...revisionTasks,
    ...allTasks.filter(t => t.status !== "completed")
  ]);

  const requiredPendingMinutes = pendingTasks.reduce((sum, t) => sum + Number(t.durationMinutes || 30), 0);
  const dayLoad = new Map(availableDays.map(d => [d, 0]));
  const scheduledDayByTaskId = new Map();

  for (const t of completedTasks) {
    scheduledDayByTaskId.set(t.id, t.dayIndex);
  }

  const unscheduledTasks = [];
  const conflicts = [];

  for (const task of pendingTasks) {
    const duration = Number(task.durationMinutes || 30);
    if (duration > effectiveDailyMinutes) {
      conflicts.push(
        `Task "${task.title}" (${duration} min) exceeds daily study capacity (${effectiveDailyMinutes} min).`
      );
      unscheduledTasks.push(task);
      continue;
    }

    // Must be scheduled on or after all prerequisites and >= requested dayIndex
    let minDay = Math.max(startDayIndex, Number(task.dayIndex || startDayIndex));
    for (const prereqId of task.prerequisiteIds || []) {
      const prereqDay = scheduledDayByTaskId.get(prereqId);
      if (prereqDay && prereqDay > minDay) {
        minDay = prereqDay;
      }
    }

    // Find earliest available day >= minDay with enough remaining capacity
    let assignedDay = null;
    for (const day of availableDays) {
      if (day < minDay) continue;
      const used = dayLoad.get(day) || 0;
      if (used + duration <= effectiveDailyMinutes) {
        assignedDay = day;
        dayLoad.set(day, used + duration);
        break;
      }
    }

    if (assignedDay === null) {
      unscheduledTasks.push(task);
    } else {
      scheduledDayByTaskId.set(task.id, assignedDay);
      task.dayIndex = assignedDay;
      if (constraints.preferredWindows && !task.scheduledWindow) {
        task.scheduledWindow = constraints.preferredWindows;
      }
    }
  }

  // Rebuild milestones preserving structure and updating scheduled tasks
  const scheduledTaskMap = new Map(
    [...completedTasks, ...pendingTasks.filter(t => scheduledDayByTaskId.has(t.id))].map(t => [t.id, t])
  );

  const updatedMilestones = (plan.milestones || []).map(m => {
    const tasksForMilestone = (m.tasks || [])
      .map(t => scheduledTaskMap.get(t.id))
      .filter(Boolean);
    return { ...m, tasks: tasksForMilestone };
  });

  // Attach any newly injected revision tasks to the first milestone or a dedicated Revision milestone
  const injectedRevs = revisionTasks.filter(r => scheduledDayByTaskId.has(r.id));
  if (injectedRevs.length > 0 && updatedMilestones.length > 0) {
    updatedMilestones[0] = {
      ...updatedMilestones[0],
      tasks: [...injectedRevs, ...updatedMilestones[0].tasks]
    };
  }

  const nonEmptyMilestones = updatedMilestones.filter(m => m.tasks.length > 0);
  const feasible = unscheduledTasks.length === 0 && conflicts.length === 0;

  let feasibilityReport = {
    feasible,
    totalAvailableDays: availableDays.length,
    effectiveDailyMinutes,
    rawDailyMinutes,
    bufferMinutes,
    requiredMinutes: requiredPendingMinutes,
    availableMinutes: totalAvailableMinutes,
    unscheduledCount: unscheduledTasks.length,
    conflicts,
    reason: null,
    suggestions: []
  };

  if (!feasible) {
    const neededDays = effectiveDailyMinutes > 0
      ? Math.ceil(requiredPendingMinutes / effectiveDailyMinutes)
      : constraints.deadlineDays;
    const neededHoursPerDay = availableDays.length > 0
      ? Math.ceil(((requiredPendingMinutes / availableDays.length + bufferMinutes) / 60) * 2) / 2
      : constraints.hoursPerDay;

    feasibilityReport.reason =
      conflicts[0] ||
      `The requested goal requires ${requiredPendingMinutes} minutes across ${pendingTasks.length} tasks, which exceeds the ${totalAvailableMinutes} available minutes within your ${constraints.deadlineDays}-day deadline.`;
    feasibilityReport.suggestions = [
      `Extend deadline to at least ${Math.max(constraints.deadlineDays + 1, Math.ceil((neededDays * 7) / Math.max(1, constraints.availableDaysPerWeek || 7)))} days`,
      `Increase daily study time to ${Math.max(constraints.hoursPerDay, neededHoursPerDay)} hours/day`,
      "Reduce scope or mark lower-priority tasks as optional"
    ];
  }

  return {
    scheduledPlan: {
      ...plan,
      durationDays: constraints.deadlineDays,
      dailyMinutes: rawDailyMinutes,
      milestones: nonEmptyMilestones
    },
    feasibility: feasibilityReport,
    dayLoad: Object.fromEntries(dayLoad)
  };
}
