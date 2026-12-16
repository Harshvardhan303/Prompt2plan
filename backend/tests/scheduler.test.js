import test from "node:test";
import assert from "node:assert/strict";
import {
  getAvailableDayIndices,
  schedulePlanDeterministically
} from "../src/services/scheduler.js";

const baseConstraints = {
  title: "Learn Java DSA",
  deadlineDays: 7,
  hoursPerDay: 1, // 60 min/day
  availableDaysPerWeek: 6,
  unavailableDays: ["Sunday"],
  breakPreferences: "None",
  level: "Beginner"
};

test("getAvailableDayIndices skips unavailable days and respects days per week", () => {
  const days = getAvailableDayIndices(baseConstraints);
  assert.deepEqual(days, [1, 2, 3, 4, 5, 6]); // Day 7 is Sunday
});

test("scheduler enforces daily workload limits and prerequisite ordering", () => {
  const plan = {
    title: "Test Plan",
    summary: "Test",
    durationDays: 7,
    dailyMinutes: 60,
    milestones: [
      {
        id: "ms-1",
        module: "Module 1",
        name: "Week 1",
        description: "Basics",
        weekNumber: 1,
        topics: ["Arrays"],
        tasks: [
          {
            id: "task-002",
            title: "Dependent Task",
            dayIndex: 1,
            durationMinutes: 40,
            priority: "high",
            difficulty: "beginner",
            category: "practice",
            prerequisiteIds: ["task-001"],
            status: "pending"
          },
          {
            id: "task-001",
            title: "Prerequisite Task",
            dayIndex: 1,
            durationMinutes: 40,
            priority: "high",
            difficulty: "beginner",
            category: "learning",
            prerequisiteIds: [],
            status: "pending"
          }
        ]
      }
    ]
  };

  const { scheduledPlan, feasibility, dayLoad } = schedulePlanDeterministically(plan, baseConstraints);
  assert.equal(feasibility.feasible, true);

  const tasks = scheduledPlan.milestones[0].tasks;
  const t1 = tasks.find(t => t.id === "task-001");
  const t2 = tasks.find(t => t.id === "task-002");
  assert.ok(t1.dayIndex <= t2.dayIndex, "Prerequisite must be scheduled on or before dependent");
  assert.equal(t1.dayIndex, 1);
  assert.equal(t2.dayIndex, 2); // 40 + 40 = 80 > 60, so moved to day 2
  assert.ok(dayLoad[1] <= 60 && dayLoad[2] <= 60);
});

test("scheduler detects deadline infeasibility without mutating constraints", () => {
  const tightConstraints = { ...baseConstraints, deadlineDays: 2, hoursPerDay: 1 };
  const plan = {
    title: "Heavy Plan",
    summary: "Too much work",
    durationDays: 2,
    dailyMinutes: 60,
    milestones: [
      {
        id: "ms-1",
        module: "M1",
        name: "W1",
        description: "D",
        weekNumber: 1,
        topics: [],
        tasks: [
          { id: "t1", title: "T1", dayIndex: 1, durationMinutes: 60, status: "pending" },
          { id: "t2", title: "T2", dayIndex: 1, durationMinutes: 60, status: "pending" },
          { id: "t3", title: "T3", dayIndex: 2, durationMinutes: 60, status: "pending" }
        ]
      }
    ]
  };

  const { scheduledPlan, feasibility } = schedulePlanDeterministically(plan, tightConstraints);
  assert.equal(feasibility.feasible, false);
  assert.ok(feasibility.reason.includes("exceeds"));
  assert.ok(feasibility.suggestions.length > 0);
  assert.equal(scheduledPlan.durationDays, 2); // Constraints preserved
});
