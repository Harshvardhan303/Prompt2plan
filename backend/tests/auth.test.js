import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../src/app.js";
import { JsonPlanStore } from "../src/services/store.js";

import { SupabasePlanStore } from "../src/services/supabaseStore.js";

test("Protected routes reject missing/invalid Bearer token when Supabase Auth is enabled and allow valid user", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-auth-"));
  const store = new JsonPlanStore(path.join(tmpDir, "store.json"));

  const mockSupabaseClient = {
    auth: {
      getUser: async (token) => {
        if (token === "valid-jwt-token") {
          return { data: { user: { id: "user-uuid-123", email: "user@example.com" } }, error: null };
        }
        return { data: { user: null }, error: { message: "Invalid token" } };
      }
    }
  };

  const fakeProvider = {
    isConfigured: () => false,
    getInfo: () => ({ provider: "gemini", model: "gemini-3.5-flash-lite", configured: false })
  };

  const app = createApp({
    aiProvider: fakeProvider,
    supabaseClient: mockSupabaseClient,
    store
  });

  const srv = await new Promise(resolve => {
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

  try {
    // 1. /api/health is public
    const health = await fetch(`${srv.baseUrl}/api/health`).then(r => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.supabaseConfigured, true);
    assert.equal(health.authRequired, true);

    // 2. Protected route without token -> 401
    const noAuth = await fetch(`${srv.baseUrl}/api/plans`);
    assert.equal(noAuth.status, 401);

    // 3. Protected route with invalid token -> 401
    const badAuth = await fetch(`${srv.baseUrl}/api/plans`, {
      headers: { Authorization: "Bearer wrong-token" }
    });
    assert.equal(badAuth.status, 401);

    // 4. Protected route with valid token -> 200
    const okAuth = await fetch(`${srv.baseUrl}/api/plans`, {
      headers: { Authorization: "Bearer valid-jwt-token" }
    });
    assert.equal(okAuth.status, 200);
    const data = await okAuth.json();
    assert.deepEqual(data.plans, []);
  } finally {
    await srv.close();
  }
});

test("SupabasePlanStore enforces user ownership across Account A and Account B", async () => {
  const tables = {
    plans: new Map(),
    topics: new Map(),
    assessments: new Map(),
    quiz_sessions: new Map()
  };
  const pkMap = {
    plans: "id",
    topics: "topic_id",
    assessments: "assessment_id",
    quiz_sessions: "session_id"
  };

  const mockDb = {
    from(table) {
      const filters = {};
      return {
        select() {
          return this;
        },
        eq(col, val) {
          filters[col] = val;
          return this;
        },
        async maybeSingle() {
          const pk = pkMap[table];
          const row = tables[table].get(filters[pk]);
          if (!row) return { data: null, error: null };
          if (filters.user_id && row.user_id !== filters.user_id) {
            return { data: null, error: null };
          }
          return { data: row, error: null };
        },
        upsert(payload) {
          const pk = pkMap[table];
          tables[table].set(payload[pk], payload);
          return {
            select: () => ({
              single: async () => ({ data: payload, error: null })
            })
          };
        }
      };
    }
  };

  const store = new SupabasePlanStore(mockDb);
  await store.savePlan({ id: "plan-1", constraints: {}, plan: { title: "A Plan", milestones: [] } }, "user-A");

  // Account B cannot read Account A's plan
  const bRead = await store.getPlan("plan-1", "user-B");
  assert.equal(bRead, null);

  // Account B cannot overwrite Account A's plan via colliding ID
  await assert.rejects(
    () => store.savePlan({ id: "plan-1", constraints: {}, plan: { title: "Hijacked", milestones: [] } }, "user-B"),
    (err) => err.status === 403 && err.code === "FORBIDDEN"
  );

  // Account A's plan remains intact
  const aRead = await store.getPlan("plan-1", "user-A");
  assert.equal(aRead.plan.title, "A Plan");

  // Topics ownership
  await store.upsertTopic(
    { topicId: "topic-1", planId: "plan-1", topicName: "Graphs", sourceTaskId: "t1", learnedAt: "2026-01-01T00:00:00Z", nextReviewAt: "2026-01-02T00:00:00Z", reviewIntervalDays: 1, reviewCount: 0, lastRecallScore: null, status: "learning" },
    "user-A"
  );
  await assert.rejects(
    () => store.upsertTopic({ topicId: "topic-1", planId: "plan-1", topicName: "Hijacked", sourceTaskId: "t1" }, "user-B"),
    (err) => err.status === 403 && err.code === "FORBIDDEN"
  );

  // Assessments ownership
  await store.upsertAssessment(
    { assessmentId: "plan-1::task::t1", planId: "plan-1", level: "task", unitId: "t1", unitTitle: "Graphs", status: "in_progress", questions: [] },
    "user-A"
  );
  assert.equal(await store.getAssessment("plan-1::task::t1", "user-B"), null);
  await assert.rejects(
    () => store.upsertAssessment({ assessmentId: "plan-1::task::t1", planId: "plan-1", level: "task", unitId: "t1", unitTitle: "Hijacked", status: "completed", questions: [] }, "user-B"),
    (err) => err.status === 403 && err.code === "FORBIDDEN"
  );

  // Quiz sessions ownership
  await store.saveQuizSession(
    { sessionId: "qs-1", topicId: "topic-1", topicName: "Graphs", interleave: false, questions: [], answers: {} },
    "user-A"
  );
  assert.equal(await store.getQuizSession("qs-1", "user-B"), null);
  await assert.rejects(
    () => store.saveQuizSession({ sessionId: "qs-1", topicId: "topic-1", topicName: "Hijacked", interleave: false, questions: [], answers: {} }, "user-B"),
    (err) => err.status === 403 && err.code === "FORBIDDEN"
  );
});

test("POST /api/migrate-local requires auth when enabled, preserves states, and prevents duplicates", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-migrate-"));
  const store = new JsonPlanStore(path.join(tmpDir, "store.json"));
  const mockSupabaseClient = {
    auth: {
      getUser: async (token) =>
        token === "token-A"
          ? { data: { user: { id: "user-A", email: "a@example.com" } }, error: null }
          : { data: { user: null }, error: { message: "Invalid" } }
    }
  };
  const app = createApp({
    aiProvider: { isConfigured: () => false, getInfo: () => ({ provider: "gemini", model: "test", configured: false }) },
    supabaseClient: mockSupabaseClient,
    store
  });

  const srv = await new Promise(resolve => {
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

  try {
    const payload = {
      plans: [
        {
          id: "p-local-1",
          constraints: { title: "Local Plan" },
          plan: {
            title: "Local Plan",
            milestones: [{ id: "m1", tasks: [{ id: "task-1", title: "Arrays", status: "completed", dayIndex: 1, durationMinutes: 30 }] }]
          }
        }
      ],
      topics: [{ topicId: "t-1", planId: "p-local-1", topicName: "Arrays", sourceTaskId: "task-1", learnedAt: "2026-01-01T00:00:00Z", nextReviewAt: "2026-01-05T00:00:00Z", reviewIntervalDays: 4, reviewCount: 1, lastRecallScore: 0.9, status: "learning" }],
      attempts: [{ attemptId: "att-1", planId: "p-local-1", topicId: "t-1", topicName: "Arrays", revisionDate: "2026-01-01T00:00:00Z", method: "mcq", questionsAttempted: 2, correctAnswers: 2, incorrectAnswers: 0, recallScore: 1, nextScheduledReviewAt: "2026-01-05T00:00:00Z" }],
      assessments: [{ assessmentId: "p-local-1::task::task-1", planId: "p-local-1", level: "task", unitId: "task-1", unitTitle: "Arrays", status: "in_progress", currentAttempt: { currentIndex: 2, answers: { q1: 0 } }, questions: [] }],
      assessmentAttempts: [{ attemptId: "aa-1", assessmentId: "p-local-1::task::task-1", planId: "p-local-1", level: "task", unitId: "task-1", unitTitle: "Arrays", completedAt: "2026-01-01T00:00:00Z", totalQuestions: 3, correctAnswers: 3, incorrectAnswers: 0, scorePercent: 100 }]
    };

    // Unauthenticated migration rejected with 401
    const unauth = await fetch(`${srv.baseUrl}/api/migrate-local`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    assert.equal(unauth.status, 401);

    const first = await fetch(`${srv.baseUrl}/api/migrate-local`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-A" },
      body: JSON.stringify(payload)
    }).then(r => r.json());
    assert.deepEqual(first.migrated, { plans: 1, topics: 1, attempts: 1, assessments: 1, assessmentAttempts: 1 });

    // Verify completed task, revision date, and paused assessment position are preserved
    const savedPlan = store.getPlan("p-local-1");
    assert.equal(savedPlan.plan.milestones[0].tasks[0].status, "completed");
    assert.equal(store.listTopics("p-local-1")[0].nextReviewAt, "2026-01-05T00:00:00Z");
    assert.equal(store.getAssessment("p-local-1::task::task-1").currentAttempt.currentIndex, 2);

    // Second run must not duplicate anything
    const second = await fetch(`${srv.baseUrl}/api/migrate-local`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer token-A" },
      body: JSON.stringify(payload)
    }).then(r => r.json());
    assert.deepEqual(second.migrated, { plans: 0, topics: 0, attempts: 0, assessments: 0, assessmentAttempts: 0 });
  } finally {
    await srv.close();
  }
});

test("createApp throws when VERCEL=1 and Supabase is not configured", () => {
  const prevVercel = process.env.VERCEL;
  process.env.VERCEL = "1";
  try {
    assert.throws(
      () =>
        createApp({
          aiProvider: { isConfigured: () => false, getInfo: () => ({ provider: "gemini", model: "test", configured: false }) },
          supabaseClient: null,
          store: null
        }),
      /Supabase configuration/
    );
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
  }
});

test("Schema and migration protect revision_attempts and assessment_attempts from direct user deletion while preserving cascade", () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const schemaSql = fs.readFileSync(path.join(repoRoot, "supabase", "schema.sql"), "utf8");
  const migrationSql = fs.readFileSync(
    path.join(repoRoot, "supabase", "migrations", "20261217_001_protect_attempt_history_delete.sql"),
    "utf8"
  );

  // schema.sql must not grant DELETE policies to authenticated users on attempt history tables
  assert.doesNotMatch(schemaSql, /create policy "rev_attempts_delete_own"/i);
  assert.doesNotMatch(schemaSql, /create policy "assess_attempts_delete_own"/i);
  assert.match(schemaSql, /create policy "rev_attempts_select_own"/i);
  assert.match(schemaSql, /create policy "rev_attempts_insert_own"/i);
  assert.match(schemaSql, /create policy "assess_attempts_select_own"/i);
  assert.match(schemaSql, /create policy "assess_attempts_insert_own"/i);
  assert.match(schemaSql, /revoke delete on public\.revision_attempts, public\.assessment_attempts from authenticated;/i);
  assert.match(schemaSql, /references auth\.users\(id\) on delete cascade/i);

  // Migration must non-destructively drop the policies and revoke DELETE
  assert.match(migrationSql, /drop policy if exists "rev_attempts_delete_own" on public\.revision_attempts;/i);
  assert.match(migrationSql, /drop policy if exists "assess_attempts_delete_own" on public\.assessment_attempts;/i);
  assert.match(migrationSql, /revoke delete on public\.revision_attempts from authenticated;/i);
  assert.match(migrationSql, /revoke delete on public\.assessment_attempts from authenticated;/i);

  // Store API exposes no direct attempt deletion methods
  assert.equal(typeof SupabasePlanStore.prototype.deleteAttempt, "undefined");
  assert.equal(typeof SupabasePlanStore.prototype.deleteAssessmentAttempt, "undefined");
});
