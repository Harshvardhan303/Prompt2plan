import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.js";
import { JsonPlanStore } from "../src/services/store.js";
import { AIProviderError } from "../src/services/aiProvider.js";

function createTestServer(aiProvider) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-test-"));
  const store = new JsonPlanStore(path.join(tmpDir, "store.json"));
  const app = createApp({ aiProvider, store });
  return new Promise(resolve => {
    const server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise(done => {
            server.closeAllConnections?.();
            server.close(() => done());
          })
      });
    });
  });
}

test("API end-to-end: generate plan, complete task -> topic, recall, review, and adaptive replan", async () => {
  const fakeProvider = {
    isConfigured: () => false,
    getInfo: () => ({ provider: "gemini", model: "gemini-3.5-flash-lite", configured: false })
  };

  const srv = await createTestServer(fakeProvider);
  try {
    // 1. Health
    const health = await fetch(`${srv.baseUrl}/api/health`).then(r => r.json());
    assert.equal(health.ok, true);

    // 2. Analyze goal
    const analyzed = await fetch(`${srv.baseUrl}/api/analyze-goal`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rawInput: "I want to learn Java DSA in 14 days for 2 hours daily" })
    }).then(r => r.json());
    assert.equal(analyzed.extracted.deadlineDays, 14);
    assert.equal(analyzed.extracted.hoursPerDay, 2);

    // 3. Invalid generate-plan payload returns 400
    const badRes = await fetch(`${srv.baseUrl}/api/generate-plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ constraints: { title: "" } })
    });
    assert.equal(badRes.status, 400);

    // 4. Generate plan in demo mode
    const gen = await fetch(`${srv.baseUrl}/api/generate-plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        useDemo: true,
        constraints: {
          title: "Learn Java DSA",
          deadlineDays: 14,
          hoursPerDay: 2,
          availableDaysPerWeek: 6,
          unavailableDays: ["Sunday"],
          level: "Beginner"
        }
      })
    }).then(r => r.json());

    assert.ok(gen.planId);
    assert.equal(gen.demo, true);
    assert.equal(gen.feasibility.feasible, true);

    const firstTask = gen.plan.milestones[0].tasks[0];
    const secondTask = gen.plan.milestones[0].tasks[1];

    // 5. Complete first task -> auto-creates topic record
    const patch1 = await fetch(`${srv.baseUrl}/api/tasks/${firstTask.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: gen.planId, status: "completed" })
    }).then(r => r.json());
    assert.equal(patch1.task.status, "completed");
    assert.ok(patch1.createdTopic);

    // 6. Mark second task missed
    await fetch(`${srv.baseUrl}/api/tasks/${secondTask.id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planId: gen.planId, status: "missed" })
    });

    // 7. Generate MCQ recall (answers must NOT be exposed), submit answer, and record review
    const recall = await fetch(`${srv.baseUrl}/api/memory/recall`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        topicId: patch1.createdTopic.topicId,
        topicName: patch1.createdTopic.topicName,
        useDemo: true
      })
    }).then(r => r.json());
    assert.ok(recall.sessionId);
    assert.ok(recall.questions.length >= 2);
    assert.equal(recall.questions[0].options.length, 4);
    assert.equal(recall.questions[0].correctOptionId, undefined);
    assert.equal(recall.questions[0].explanation, undefined);

    const answerRes = await fetch(`${srv.baseUrl}/api/memory/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: recall.sessionId,
        questionId: recall.questions[0].id,
        selectedOptionId: "A"
      })
    }).then(r => r.json());
    assert.equal(answerRes.isCorrect, true);
    assert.equal(answerRes.correctOptionId, "A");
    assert.ok(answerRes.explanation);

    // Prevent changing submitted answer
    const dupAnswerRes = await fetch(`${srv.baseUrl}/api/memory/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: recall.sessionId,
        questionId: recall.questions[0].id,
        selectedOptionId: "B"
      })
    });
    assert.equal(dupAnswerRes.status, 409);

    const review = await fetch(`${srv.baseUrl}/api/memory/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planId: gen.planId,
        topicId: patch1.createdTopic.topicId,
        questionsAttempted: 3,
        correctAnswers: 3,
        incorrectAnswers: 0
      })
    }).then(r => r.json());
    assert.equal(review.attempt.recallScore, 1);
    assert.equal(review.topic.reviewIntervalDays, 3);

    // 8. Adaptive replan preserves completed task and reschedules missed task
    const savedPlan = await fetch(`${srv.baseUrl}/api/plans/${gen.planId}`).then(r => r.json());
    const replan = await fetch(`${srv.baseUrl}/api/replan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planId: gen.planId,
        constraints: savedPlan.constraints,
        currentPlan: savedPlan.plan,
        currentDayIndex: 3,
        useDemo: true
      })
    }).then(r => r.json());

    const replannedTasks = replan.plan.milestones.flatMap(m => m.tasks);
    const preservedFirst = replannedTasks.find(t => t.id === firstTask.id);
    const rescheduledSecond = replannedTasks.find(t => t.id === secondTask.id);
    assert.equal(preservedFirst.status, "completed");
    assert.equal(rescheduledSecond.status, "pending");
    assert.ok(rescheduledSecond.dayIndex >= 3);
    assert.equal(replan.plan.version, 2);
  } finally {
    await srv.close();
  }
});

test("Live AI failure returns explicit error instead of silently returning fake plan", async () => {
  const failingLiveProvider = {
    isConfigured: () => true,
    getInfo: () => ({ provider: "gemini", model: "gemini-3.5-flash-lite", configured: true }),
    generateStructuredJson: async () => {
      throw new AIProviderError("Gemini API rate limit exceeded.", {
        code: "RATE_LIMIT",
        status: 429,
        retryable: true
      });
    }
  };

  const srv = await createTestServer(failingLiveProvider);
  try {
    const res = await fetch(`${srv.baseUrl}/api/generate-plan`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        useDemo: false,
        constraints: {
          title: "Learn Rust",
          deadlineDays: 14,
          hoursPerDay: 1,
          level: "Beginner"
        }
      })
    });
    assert.equal(res.status, 429);
    const data = await res.json();
    assert.equal(data.demo, false);
    assert.equal(data.code, "RATE_LIMIT");
  } finally {
    await srv.close();
  }
});
