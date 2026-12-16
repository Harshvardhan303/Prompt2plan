import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.js";
import { JsonPlanStore } from "../src/services/store.js";
import { AIProviderError } from "../src/services/aiProvider.js";

function buildSamplePlan() {
  return {
    id: "plan-assess-1",
    title: "Java Foundations Plan",
    summary: "Learn Java fundamentals across chapters and modules.",
    durationDays: 14,
    dailyMinutes: 120,
    learningPhases: ["Phase 1"],
    milestones: [
      {
        id: "ch-1",
        module: "Module 1: Core Java",
        name: "Chapter 1: Variables & Types",
        description: "Primitives and operators",
        weekNumber: 1,
        topics: ["Variables", "Operators"],
        topicOutlines: [{ topic: "Variables", subtopics: ["int", "double", "String"] }],
        tasks: [
          {
            id: "task-1",
            title: "Study Java Variables",
            description: "Primitive types and declarations",
            dayIndex: 1,
            durationMinutes: 45,
            priority: "high",
            difficulty: "beginner",
            category: "learning",
            prerequisiteIds: [],
            instructions: ["Read primitive types"],
            practiceActivity: "Declare 5 variables",
            deliverable: "Variables.java",
            successCriteria: ["Explain int vs double"],
            topics: ["Variables"],
            subtopics: ["int", "double"],
            status: "pending"
          },
          {
            id: "task-2",
            title: "Practice Java Operators",
            description: "Arithmetic and boolean operators",
            dayIndex: 2,
            durationMinutes: 45,
            priority: "medium",
            difficulty: "beginner",
            category: "practice",
            prerequisiteIds: ["task-1"],
            instructions: ["Write expressions"],
            practiceActivity: "Evaluate 5 expressions",
            deliverable: "Operators.java",
            successCriteria: ["Predict output accurately"],
            topics: ["Operators"],
            subtopics: ["Arithmetic", "Boolean"],
            status: "pending"
          }
        ]
      },
      {
        id: "ch-2",
        module: "Module 1: Core Java",
        name: "Chapter 2: Control Flow",
        description: "Conditionals and loops",
        weekNumber: 2,
        topics: ["Conditionals"],
        topicOutlines: [{ topic: "Conditionals", subtopics: ["if/else", "switch"] }],
        tasks: [
          {
            id: "task-3",
            title: "Study Conditionals",
            description: "if/else and switch statements",
            dayIndex: 3,
            durationMinutes: 45,
            priority: "high",
            difficulty: "beginner",
            category: "learning",
            prerequisiteIds: ["task-2"],
            instructions: ["Trace branching"],
            practiceActivity: "Write a grading classifier",
            deliverable: "Grade.java",
            successCriteria: ["Handle all branches"],
            topics: ["Conditionals"],
            subtopics: ["if/else"],
            status: "pending"
          }
        ]
      }
    ]
  };
}

function makeMockQuestions(count, topics) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `gen-q-${idx + 1}`,
    topicName: topics[idx % topics.length],
    difficulty: "beginner",
    question: `Question ${idx + 1} about ${topics[idx % topics.length]}?`,
    options: [
      { id: "A", text: "Correct option" },
      { id: "B", text: "Distractor B" },
      { id: "C", text: "Distractor C" },
      { id: "D", text: "Distractor D" }
    ],
    correctOptionId: "A",
    hint: "Think carefully",
    explanation: "Option A is correct."
  }));
}

function createTestServer({ aiProvider, storePath }) {
  const store = new JsonPlanStore(storePath);
  const app = createApp({ aiProvider, store });
  return new Promise(resolve => {
    const server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        store,
        close: () =>
          new Promise(done => {
            server.closeAllConnections?.();
            server.close(() => done());
          })
      });
    });
  });
}

test("Assessments: Task -> Chapter -> Module triggering, queueing order, caching, security, scoring, retakes & persistence", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-assess-"));
  const storePath = path.join(tmpDir, "store.json");
  let geminiCallCount = 0;

  const mockProvider = {
    isConfigured: () => true,
    getInfo: () => ({ provider: "gemini", model: "gemini-3.5-flash-lite", configured: true }),
    generateStructuredJson: async ({ userPrompt }) => {
      geminiCallCount++;
      if (userPrompt.includes("Module Assessment")) {
        return { questions: makeMockQuestions(10, ["Variables", "Operators", "Conditionals"]) };
      }
      if (userPrompt.includes("Chapter Assessment")) {
        return { questions: makeMockQuestions(6, ["Variables", "Operators"]) };
      }
      return { questions: makeMockQuestions(4, ["Variables"]) };
    }
  };

  let srv = await createTestServer({ aiProvider: mockProvider, storePath });
  const plan = buildSamplePlan();

  try {
    // Seed plan into store
    srv.store.savePlan({
      id: plan.id,
      constraints: {
        title: plan.title,
        deadlineDays: 14,
        hoursPerDay: 2,
        level: "Beginner"
      },
      plan,
      mode: "live",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    // 1. Complete task-1 -> only Task Assessment eligible
    await fetch(`${srv.baseUrl}/api/tasks/task-1/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, status: "completed" })
    });

    const trig1 = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, completedTaskId: "task-1" })
    }).then(r => r.json());

    assert.equal(trig1.eligibleAssessments.length, 1);
    assert.equal(trig1.eligibleAssessments[0].level, "task");
    const task1AssessId = trig1.eligibleAssessments[0].assessmentId;

    // 2. API retry of /trigger does not create duplicates
    const trig1Retry = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, completedTaskId: "task-1" })
    }).then(r => r.json());
    assert.equal(trig1Retry.eligibleAssessments.length, 1);
    assert.equal(trig1Retry.eligibleAssessments[0].assessmentId, task1AssessId);

    // 3. Generate questions -> answers must be hidden before submission
    const gen1 = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(task1AssessId)}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, level: "task", unitId: "task-1" })
    }).then(r => r.json());
    assert.equal(gen1.cached, false);
    assert.equal(gen1.assessment.questions.length, 4);
    assert.equal(gen1.assessment.questions[0].correctOptionId, undefined);
    assert.equal(gen1.assessment.questions[0].explanation, undefined);
    assert.equal(geminiCallCount, 1);

    // 4. Calling /generate again uses cache (no duplicate Gemini call)
    const gen1Cached = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(task1AssessId)}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, level: "task", unitId: "task-1" })
    }).then(r => r.json());
    assert.equal(gen1Cached.cached, true);
    assert.equal(geminiCallCount, 1);

    // 5. Submit poor answers (1/4 = 25%) -> identifies weak topic & schedules 1-day revision, keeps task completed!
    const qs1 = gen1.assessment.questions;
    for (let i = 0; i < qs1.length; i++) {
      const ans = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(task1AssessId)}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionId: qs1[i].id,
          selectedOptionId: i === 0 ? "A" : "B"
        })
      }).then(r => r.json());
      assert.equal(ans.evaluation.isCorrect, i === 0);
      assert.equal(ans.evaluation.correctOptionId, "A");
      assert.ok(ans.evaluation.explanation);
    }

    const comp1 = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(task1AssessId)}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, reviewDate: "2026-12-15T10:00:00.000Z" })
    }).then(r => r.json());

    assert.equal(comp1.attempt.scorePercent, 25);
    assert.equal(comp1.attempt.correctAnswers, 1);
    assert.equal(comp1.attempt.incorrectAnswers, 3);
    assert.equal(comp1.weakTopics.length, 1);
    assert.equal(comp1.weakTopics[0].topicName, "Variables");
    assert.equal(comp1.updatedTopics[0].status, "needs_revision");
    assert.equal(comp1.updatedTopics[0].reviewIntervalDays, 1);

    // Failed score must NOT undo task completion
    const storedPlan = await fetch(`${srv.baseUrl}/api/plans/${plan.id}`).then(r => r.json());
    const storedTask1 = storedPlan.plan.milestones[0].tasks.find(t => t.id === "task-1");
    assert.equal(storedTask1.status, "completed");

    // 6. Intentional retake reuses cached questions and preserves previous attempt history
    const retakeRes = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(task1AssessId)}/retake`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    }).then(r => r.json());
    assert.equal(retakeRes.assessment.status, "in_progress");
    assert.equal(geminiCallCount, 1);

    for (const q of qs1) {
      await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(task1AssessId)}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ questionId: q.id, selectedOptionId: "A" })
      });
    }
    const compRetake = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(task1AssessId)}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, reviewDate: "2026-12-15T11:00:00.000Z" })
    }).then(r => r.json());
    assert.equal(compRetake.attempt.scorePercent, 100);
    assert.equal(compRetake.assessment.attemptsCount, 2);
    assert.equal(compRetake.updatedTopics[0].reviewIntervalDays, 3);

    // 7. Complete task-2 (final task of ch-1) -> triggers Task(task-2) AND Chapter(ch-1) in strict order!
    await fetch(`${srv.baseUrl}/api/tasks/task-2/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, status: "completed" })
    });
    const trig2 = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, completedTaskId: "task-2" })
    }).then(r => r.json());
    assert.deepEqual(
      trig2.eligibleAssessments.map(a => a.level),
      ["task", "chapter"]
    );

    // 8. Complete task-3 (final task of ch-2 and Module 1) -> triggers Task(task-3) -> Chapter(ch-2) -> Module(mod-module-1-core-java)!
    await fetch(`${srv.baseUrl}/api/tasks/task-3/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, status: "completed" })
    });
    const trig3 = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, completedTaskId: "task-3" })
    }).then(r => r.json());
    assert.deepEqual(
      trig3.eligibleAssessments.map(a => a.level),
      ["task", "chapter", "module"]
    );

    // 9. Restart server (simulate refresh/restart) -> all assessments and attempt history persist without duplicates
    await srv.close();
    srv = await createTestServer({ aiProvider: mockProvider, storePath });

    const persisted = await fetch(`${srv.baseUrl}/api/plans/${plan.id}/assessments`).then(r => r.json());
    assert.equal(persisted.attempts.length, 2);
    const persistedTask1 = persisted.assessments.find(a => a.assessmentId === task1AssessId);
    assert.equal(persistedTask1.status, "completed");
    assert.equal(persistedTask1.lastScorePercent, 100);

    // Re-triggering task-1 must NOT recreate completed task-1 assessment
    const trigAfterRefresh = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, completedTaskId: "task-1" })
    }).then(r => r.json());
    assert.equal(trigAfterRefresh.eligibleAssessments.some(a => a.assessmentId === task1AssessId), false);
  } finally {
    await srv.close();
  }
});

test("Gemini failure does NOT create fake questions and keeps task marked completed", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-assess-fail-"));
  const storePath = path.join(tmpDir, "store.json");
  const failingProvider = {
    isConfigured: () => true,
    getInfo: () => ({ provider: "gemini", model: "gemini-3.5-flash-lite", configured: true }),
    generateStructuredJson: async () => {
      throw new AIProviderError("Gemini service temporarily unavailable.", {
        code: "RATE_LIMIT",
        status: 429,
        retryable: true
      });
    }
  };

  const srv = await createTestServer({ aiProvider: failingProvider, storePath });
  const plan = buildSamplePlan();

  try {
    srv.store.savePlan({
      id: plan.id,
      constraints: { title: plan.title, deadlineDays: 14, hoursPerDay: 2, level: "Beginner" },
      plan,
      mode: "live",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    await fetch(`${srv.baseUrl}/api/tasks/task-1/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, status: "completed" })
    });

    const trig = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, completedTaskId: "task-1" })
    }).then(r => r.json());

    const assessmentId = trig.eligibleAssessments[0].assessmentId;
    const genRes = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(assessmentId)}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan.id, level: "task", unitId: "task-1" })
    });

    assert.equal(genRes.status, 429);
    const errBody = await genRes.json();
    assert.equal(errBody.code, "RATE_LIMIT");

    // No fake questions stored, and task remains completed
    const stored = await fetch(`${srv.baseUrl}/api/plans/${plan.id}/assessments`).then(r => r.json());
    assert.equal(stored.assessments[0].questions.length, 0);

    const storedPlan = await fetch(`${srv.baseUrl}/api/plans/${plan.id}`).then(r => r.json());
    assert.equal(storedPlan.plan.milestones[0].tasks[0].status, "completed");
  } finally {
    await srv.close();
  }
});

test("Setup tasks skip conceptual MCQs, paused question position persists, and multi-plan assessments stay isolated", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-assess-pos-"));
  const storePath = path.join(tmpDir, "store.json");
  const mockProvider = {
    isConfigured: () => true,
    getInfo: () => ({ provider: "gemini", model: "gemini-3.5-flash-lite", configured: true }),
    generateStructuredJson: async () => ({
      questions: makeMockQuestions(4, ["Variables"])
    })
  };

  let srv = await createTestServer({ aiProvider: mockProvider, storePath });
  const plan1 = buildSamplePlan();
  plan1.milestones[0].tasks.unshift({
    id: "task-setup",
    title: "Install JDK and Setup IDE",
    description: "Download JDK",
    dayIndex: 1,
    durationMinutes: 30,
    priority: "medium",
    difficulty: "beginner",
    category: "practice",
    prerequisiteIds: [],
    instructions: ["Install JDK"],
    practiceActivity: "Run java -version",
    deliverable: "Working JDK",
    successCriteria: ["java -version works"],
    topics: ["JDK Setup"],
    subtopics: [],
    status: "completed"
  });

  try {
    srv.store.savePlan({
      id: plan1.id,
      constraints: { title: plan1.title, deadlineDays: 14, hoursPerDay: 2, level: "Beginner" },
      plan: plan1,
      mode: "live",
      status: "active",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });

    // Setup task should NOT trigger conceptual Task MCQ
    const trigSetup = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan1.id, completedTaskId: "task-setup", plan: plan1 })
    }).then(r => r.json());
    assert.equal(trigSetup.eligibleAssessments.length, 0);

    // Complete task-1, generate MCQs, answer Q1, move to index 2 and pause
    await fetch(`${srv.baseUrl}/api/tasks/task-1/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan1.id, status: "completed" })
    });
    const trig1 = await fetch(`${srv.baseUrl}/api/assessments/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan1.id, completedTaskId: "task-1" })
    }).then(r => r.json());
    const aId = trig1.eligibleAssessments[0].assessmentId;

    const gen = await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(aId)}/generate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: plan1.id, level: "task", unitId: "task-1" })
    }).then(r => r.json());

    await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(aId)}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questionId: gen.assessment.questions[0].id, selectedOptionId: "A" })
    });

    await fetch(`${srv.baseUrl}/api/assessments/${encodeURIComponent(aId)}/position`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ currentIndex: 2 })
    });

    // Restart server and verify saved position=2 and plan-2 isolation
    await srv.close();
    srv = await createTestServer({ aiProvider: mockProvider, storePath });

    const p1Assess = await fetch(`${srv.baseUrl}/api/plans/${plan1.id}/assessments`).then(r => r.json());
    assert.equal(p1Assess.assessments[0].currentAttempt.currentIndex, 2);

    const p2Assess = await fetch(`${srv.baseUrl}/api/plans/plan-other/assessments`).then(r => r.json());
    assert.equal(p2Assess.assessments.length, 0);
  } finally {
    await srv.close();
  }
});
