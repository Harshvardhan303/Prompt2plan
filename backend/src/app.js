import express from "express";
import cors from "cors";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  AnalyzeGoalRequestSchema,
  CheckAnswerRequestSchema,
  CompleteAssessmentRequestSchema,
  CreateTopicSchema,
  FeynmanExplainSchema,
  GenerateAssessmentRequestSchema,
  GeneratePlanRequestSchema,
  GoalConstraintsSchema,
  RecallRequestSchema,
  ReplanRequestSchema,
  ReviewSubmissionSchema,
  SubmitAssessmentAnswerSchema,
  TriggerAssessmentsRequestSchema,
  UpdateAssessmentPositionSchema,
  UpdateTaskStatusSchema,
  ValidatePlanRequestSchema
} from "./schemas/planSchemas.js";
import { AIProviderError, createAIProvider } from "./services/aiProvider.js";
import { analyzeGoal } from "./services/goalAnalyzer.js";
import { computePlanMetrics, generateRawPlan } from "./services/planGenerator.js";
import { schedulePlanDeterministically } from "./services/scheduler.js";
import { adaptiveReplan } from "./services/replanEngine.js";
import {
  computeMemoryStats,
  createTopicRecord,
  evaluateFeynmanExplanation,
  evaluateMcqAnswer,
  generateRecallQuestions,
  getDueRevisions,
  recordRevisionAttempt,
  rescheduleMissedRevisions,
  sanitizeQuestionsForClient,
  selectInterleavedTopics
} from "./services/memoryEngine.js";
import {
  buildAssessmentId,
  createAssessmentStub,
  evaluateAssessmentAnswer,
  evaluateAssessmentEligibility,
  extractCurriculumSource,
  finalizeAssessmentAttempt,
  generateAssessmentQuestions,
  sanitizeAssessmentForClient,
  startAssessmentRetake,
  updateAssessmentPosition
} from "./services/assessmentEngine.js";
import { JsonPlanStore } from "./services/store.js";
import { SupabasePlanStore } from "./services/supabaseStore.js";
import { createAuthMiddleware, createSupabaseAdminClient } from "./middleware/auth.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function handleError(res, err) {
  if (err instanceof AIProviderError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code,
      demo: false
    });
  }
  if (err?.status === 403 || err?.code === "FORBIDDEN") {
    return res.status(403).json({
      error: err.message || "Forbidden.",
      code: "FORBIDDEN"
    });
  }
  console.error("Unhandled API error:", err?.message || err);
  return res.status(500).json({
    error: "Internal server error.",
    code: "INTERNAL_ERROR"
  });
}

function validateBody(schema, req, res) {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    const details = parsed.error.issues.map(i => `${i.path.join(".") || "body"}: ${i.message}`);
    res.status(400).json({ error: details[0] || "Invalid request payload.", details });
    return null;
  }
  return parsed.data;
}

export function createApp({
  aiProvider = createAIProvider(),
  supabaseClient = createSupabaseAdminClient(),
  store = null
} = {}) {
  if (process.env.VERCEL === "1" && !store && !supabaseClient) {
    throw new Error(
      "Supabase configuration (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY) is required in Vercel production."
    );
  }

  const activeStore =
    store ||
    (supabaseClient
      ? new SupabasePlanStore(supabaseClient)
      : new JsonPlanStore(path.join(__dirname, "..", "data", "store.json")));
  const requireAuth = createAuthMiddleware({ supabaseClient });

  const extraOrigins = String(process.env.CORS_ORIGINS || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
  const allowedOriginPatterns = [
    /^https:\/\/prompt2plan(?:-[a-z0-9-]+)?\.vercel\.app$/i,
    /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i
  ];

  const app = express();
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (extraOrigins.includes(origin) || allowedOriginPatterns.some(rx => rx.test(origin))) {
          return callback(null, true);
        }
        return callback(new Error("Origin not allowed by CORS."));
      }
    })
  );
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (req, res) => {
    const info = aiProvider.getInfo();
    res.json({
      ok: true,
      provider: info.provider,
      model: info.model,
      genaiConfigured: info.configured,
      supabaseConfigured: Boolean(supabaseClient),
      authRequired: Boolean(supabaseClient),
      demoAvailable: true
    });
  });

  app.use("/api", requireAuth);

  app.post("/api/analyze-goal", async (req, res) => {
    const body = validateBody(AnalyzeGoalRequestSchema, req, res);
    if (!body) return;
    try {
      const result = await analyzeGoal({
        rawInput: body.rawInput,
        aiProvider,
        useDemo: body.useDemo
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/generate-plan", async (req, res) => {
    const body = validateBody(GeneratePlanRequestSchema, req, res);
    if (!body) return;
    try {
      const { plan: rawPlan, mode } = await generateRawPlan({
        constraints: body.constraints,
        aiProvider,
        useDemo: body.useDemo
      });

      const { scheduledPlan, feasibility, dayLoad } = schedulePlanDeterministically(
        rawPlan,
        body.constraints
      );

      const planId = `plan-${Date.now().toString(36)}`;
      const now = new Date().toISOString();
      const metrics = computePlanMetrics(scheduledPlan, body.constraints);
      const fullPlan = {
        ...scheduledPlan,
        id: planId,
        version: 1,
        metrics,
        createdAt: now,
        updatedAt: now,
        versions: [
          {
            version: 1,
            createdAt: now,
            changeSummary: "Initial plan generated and scheduled.",
            feasible: feasibility.feasible
          }
        ]
      };

      const record = await activeStore.savePlan({
        id: planId,
        constraints: body.constraints,
        plan: fullPlan,
        mode,
        status: "active",
        createdAt: now,
        updatedAt: now
      }, req.userId);

      res.json({
        planId,
        plan: record.plan,
        constraints: record.constraints,
        metrics,
        feasibility,
        dayLoad,
        mode,
        demo: mode === "demo"
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/validate-plan", (req, res) => {
    const body = validateBody(ValidatePlanRequestSchema, req, res);
    if (!body) return;
    const result = schedulePlanDeterministically(body.plan, body.constraints, {
      dueRevisions: body.revisions
    });
    res.json(result);
  });

  app.post("/api/replan", async (req, res) => {
    const body = validateBody(ReplanRequestSchema, req, res);
    if (!body) return;
    try {
      const dueRevisions = body.dueRevisions?.length
        ? body.dueRevisions
        : body.planId
        ? getDueRevisions(await activeStore.listTopics(body.planId, req.userId))
        : [];

      const result = await adaptiveReplan({
        constraints: body.constraints,
        currentPlan: body.currentPlan,
        dueRevisions,
        currentDayIndex: body.currentDayIndex,
        aiProvider,
        useDemo: body.useDemo
      });

      if (body.planId) {
        const existing = await activeStore.getPlan(body.planId, req.userId);
        if (existing) {
          await activeStore.savePlan({
            ...existing,
            constraints: body.constraints,
            plan: result.plan,
            updatedAt: new Date().toISOString()
          }, req.userId);
        }
      }

      res.json({
        ...result,
        demo: result.mode === "demo"
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/api/plans", async (req, res) => {
    try {
      res.json({ plans: await activeStore.listPlans(req.userId) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/api/plans/:id", async (req, res) => {
    try {
      const found = await activeStore.getPlan(req.params.id, req.userId);
      if (!found) return res.status(404).json({ error: "Plan not found." });
      res.json(found);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch("/api/plans/:id/constraints", async (req, res) => {
    try {
      const existing = await activeStore.getPlan(req.params.id, req.userId);
      if (!existing) return res.status(404).json({ error: "Plan not found." });

      const parsed = GoalConstraintsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid constraints." });
      }

      const { scheduledPlan, feasibility, dayLoad } = schedulePlanDeterministically(
        existing.plan,
        parsed.data
      );
      const updated = await activeStore.savePlan({
        ...existing,
        constraints: parsed.data,
        plan: { ...scheduledPlan, updatedAt: new Date().toISOString() },
        updatedAt: new Date().toISOString()
      }, req.userId);

      res.json({ plan: updated.plan, constraints: updated.constraints, feasibility, dayLoad });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch("/api/tasks/:taskId/status", async (req, res) => {
    const body = validateBody(UpdateTaskStatusSchema, req, res);
    if (!body) return;
    try {
      const updated = await activeStore.updateTaskStatus(req.params.taskId, body.status, body.planId || null, req.userId);
      if (!updated) {
        return res.status(404).json({ error: "Task not found." });
      }

      let createdTopic = null;
      if (body.status === "completed" && ["learning", "practice"].includes(updated.task.category)) {
        const topicName = updated.task.topics?.[0] || updated.task.title;
        const existingTopics = await activeStore.listTopics(updated.planRecord.id, req.userId);
        const result = createTopicRecord({
          existingTopics,
          topicName,
          sourceTaskId: updated.task.id
        });
        if (result.created) {
          createdTopic = await activeStore.upsertTopic({ ...result.topic, planId: updated.planRecord.id }, req.userId);
        }
      }

      res.json({
        task: updated.task,
        planId: updated.planRecord.id,
        createdTopic
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/api/plans/:id/progress", async (req, res) => {
    try {
      const found = await activeStore.getPlan(req.params.id, req.userId);
      if (!found) return res.status(404).json({ error: "Plan not found." });

      const tasks = (found.plan?.milestones || []).flatMap(m => m.tasks || []);
      const completed = tasks.filter(t => t.status === "completed").length;
      const missed = tasks.filter(t => t.status === "missed").length;
      const pending = tasks.filter(t => t.status === "pending" || t.status === "in_progress").length;

      res.json({
        planId: found.id,
        totalTasks: tasks.length,
        completed,
        missed,
        pending,
        completionPercent: tasks.length ? Math.round((completed / tasks.length) * 100) : 0,
        versions: found.plan?.versions || []
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/api/plans/:id/memory", async (req, res) => {
    try {
      const topics = await activeStore.listTopics(req.params.id, req.userId);
      const attempts = await activeStore.listAttempts(req.params.id, req.userId);
      res.json({
        planId: req.params.id,
        topics,
        attempts,
        stats: computeMemoryStats(topics, attempts)
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/memory/topics", async (req, res) => {
    const body = validateBody(CreateTopicSchema, req, res);
    if (!body) return;
    try {
      const existing = await activeStore.listTopics(body.planId || null, req.userId);
      const result = createTopicRecord({
        existingTopics: existing,
        topicName: body.topicName,
        sourceTaskId: body.sourceTaskId,
        learnedAt: body.learnedAt,
        prerequisiteTopicIds: body.prerequisiteTopicIds
      });
      const saved = result.created
        ? await activeStore.upsertTopic({ ...result.topic, planId: body.planId || "default" }, req.userId)
        : result.topic;
      res.status(result.created ? 201 : 200).json({ created: result.created, topic: saved });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get("/api/memory/due", async (req, res) => {
    try {
      const planId = req.query.planId ? String(req.query.planId) : null;
      const topics = await activeStore.listTopics(planId, req.userId);
      const attempts = await activeStore.listAttempts(planId, req.userId);
      res.json({
        due: getDueRevisions(topics),
        stats: computeMemoryStats(topics, attempts)
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/memory/recall", async (req, res) => {
    const body = validateBody(RecallRequestSchema, req, res);
    if (!body) return;
    try {
      const allTopics = await activeStore.listTopics(null, req.userId);
      const related = body.relatedTopics?.length
        ? body.relatedTopics
        : selectInterleavedTopics(allTopics, body.topicId).map(t => t.topicName);

      const result = await generateRecallQuestions({
        topicId: body.topicId,
        topicName: body.topicName,
        studyContext: body.studyContext,
        relatedTopics: related,
        interleave: body.interleave,
        aiProvider,
        useDemo: body.useDemo
      });

      const sessionId = `quiz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      await activeStore.saveQuizSession({
        sessionId,
        topicId: body.topicId,
        topicName: body.topicName,
        interleave: body.interleave,
        questions: result.questions,
        answers: {},
        createdAt: new Date().toISOString()
      }, req.userId);

      res.json({
        sessionId,
        topicId: body.topicId,
        topicName: body.topicName,
        interleave: body.interleave,
        mode: result.mode,
        demo: result.mode === "demo",
        questions: sanitizeQuestionsForClient(result.questions)
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/memory/answer", async (req, res) => {
    const body = validateBody(CheckAnswerRequestSchema, req, res);
    if (!body) return;
    try {
      const session = await activeStore.getQuizSession(body.sessionId, req.userId);
      if (!session) {
        return res.status(404).json({ error: "Quiz session not found." });
      }

      const evaluation = evaluateMcqAnswer(session, body.questionId, body.selectedOptionId);
      if (evaluation.error) {
        return res.status(evaluation.status || 400).json({ error: evaluation.error });
      }

      session.answers[body.questionId] = {
        selectedOptionId: body.selectedOptionId,
        isCorrect: evaluation.isCorrect,
        answeredAt: new Date().toISOString()
      };
      await activeStore.saveQuizSession(session, req.userId);

      res.json(evaluation);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/memory/review", async (req, res) => {
    const body = validateBody(ReviewSubmissionSchema, req, res);
    if (!body) return;
    try {
      const topics = await activeStore.listTopics(body.planId || null, req.userId);
      const allUserTopics = topics.length ? topics : await activeStore.listTopics(null, req.userId);
      const topic =
        topics.find(t => t.topicId === body.topicId) ||
        allUserTopics.find(t => t.topicId === body.topicId);
      if (!topic) {
        return res.status(404).json({ error: "Topic not found." });
      }

      const { updatedTopic, attempt } = recordRevisionAttempt({
        topic,
        method: body.method,
        questionsAttempted: body.questionsAttempted,
        correctAnswers: body.correctAnswers,
        partialAnswers: body.partialAnswers,
        incorrectAnswers: body.incorrectAnswers,
        userExplanation: body.userExplanation,
        reviewDate: body.reviewDate,
        policyIntervals: body.policyIntervals
      });

      await activeStore.upsertTopic(updatedTopic, req.userId);
      const savedAttempt = await activeStore.addAttempt(
        { ...attempt, planId: topic.planId || body.planId || "default" },
        req.userId
      );

      res.json({
        topic: updatedTopic,
        attempt: savedAttempt
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/memory/explain", async (req, res) => {
    const body = validateBody(FeynmanExplainSchema, req, res);
    if (!body) return;
    try {
      const result = await evaluateFeynmanExplanation({
        topicName: body.topicName,
        userExplanation: body.userExplanation,
        studyContext: body.studyContext,
        aiProvider,
        useDemo: body.useDemo
      });
      res.json({ ...result, demo: result.mode === "demo" });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/memory/reschedule-missed", async (req, res) => {
    try {
      const planId = req.body?.planId || null;
      const dailyCapacityMinutes = Number(req.body?.dailyCapacityMinutes || 120);
      const existingDailyMinutes = Number(req.body?.existingDailyMinutes || 0);
      const topics = await activeStore.listTopics(planId, req.userId);
      const result = rescheduleMissedRevisions({
        topics,
        dailyCapacityMinutes,
        existingDailyMinutes
      });
      if (planId) {
        await activeStore.replaceTopicsForPlan(planId, result.updatedTopics, req.userId);
      }
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  async function ensurePlanSynced(planId, planPayload, constraintsPayload, userId) {
    let record = await activeStore.getPlan(planId, userId);
    if (!record && planPayload) {
      const now = new Date().toISOString();
      record = await activeStore.savePlan({
        id: planId,
        constraints: constraintsPayload || {
          title: planPayload.title || "Learning Plan",
          deadlineDays: planPayload.durationDays || 14,
          hoursPerDay: Math.max(0.5, (planPayload.dailyMinutes || 120) / 60),
          level: "Beginner"
        },
        plan: planPayload,
        mode: "live",
        status: "active",
        createdAt: planPayload.createdAt || now,
        updatedAt: now
      }, userId);
    } else if (record && planPayload) {
      record = await activeStore.savePlan({
        ...record,
        plan: planPayload,
        constraints: constraintsPayload || record.constraints,
        updatedAt: new Date().toISOString()
      }, userId);
    }
    return record;
  }

  app.get("/api/plans/:id/assessments", async (req, res) => {
    try {
      const planId = req.params.id;
      const assessments = (await activeStore.listAssessments(planId, req.userId)).map(sanitizeAssessmentForClient);
      const attempts = await activeStore.listAssessmentAttempts(planId, null, req.userId);
      res.json({ planId, assessments, attempts });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/assessments/trigger", async (req, res) => {
    const body = validateBody(TriggerAssessmentsRequestSchema, req, res);
    if (!body) return;
    try {
      const record = await ensurePlanSynced(body.planId, body.plan, body.constraints, req.userId);
      if (!record) {
        return res.status(404).json({ error: "Plan not found." });
      }

      const existingAssessments = await activeStore.listAssessments(body.planId, req.userId);
      const eligible = evaluateAssessmentEligibility({
        planId: body.planId,
        plan: record.plan,
        completedTaskId: body.completedTaskId,
        existingAssessments
      });

      const saved = [];
      for (const a of eligible) {
        saved.push(await activeStore.upsertAssessment(a, req.userId));
      }
      res.json({
        planId: body.planId,
        completedTaskId: body.completedTaskId,
        eligibleAssessments: saved.map(sanitizeAssessmentForClient)
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/assessments/:assessmentId/generate", async (req, res) => {
    const body = validateBody(GenerateAssessmentRequestSchema, req, res);
    if (!body) return;
    try {
      const assessmentId = req.params.assessmentId;
      const existing = await activeStore.getAssessment(assessmentId, req.userId);

      const record = await ensurePlanSynced(body.planId, body.plan, body.constraints, req.userId);
      if (!record) {
        return res.status(404).json({ error: "Plan not found." });
      }

      let assessment = existing;
      if (!assessment) {
        const canonicalId = buildAssessmentId(body.planId, body.level, body.unitId);
        assessment = await activeStore.getAssessment(canonicalId, req.userId);
        if (!assessment) {
          const src = extractCurriculumSource(record.plan, body.level, body.unitId);
          if (!src.valid) {
            return res.status(422).json({ error: src.reason, code: "INSUFFICIENT_CONTENT" });
          }
          assessment = await activeStore.upsertAssessment(
            createAssessmentStub({
              planId: body.planId,
              level: body.level,
              unitId: body.unitId,
              unitTitle: src.unitTitle,
              moduleName: src.moduleName,
              chapterId: src.chapterId,
              topics: src.topics
            }),
            req.userId
          );
        }
      }

      const { assessment: generated, cached } = await generateAssessmentQuestions({
        assessment,
        plan: record.plan,
        aiProvider
      });
      const saved = await activeStore.upsertAssessment(generated, req.userId);
      res.json({
        assessment: sanitizeAssessmentForClient(saved),
        cached
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/assessments/:assessmentId/answer", async (req, res) => {
    const body = validateBody(SubmitAssessmentAnswerSchema, req, res);
    if (!body) return;
    try {
      const existing = await activeStore.getAssessment(req.params.assessmentId, req.userId);
      if (!existing) {
        return res.status(404).json({ error: "Assessment not found." });
      }

      const result = evaluateAssessmentAnswer(existing, body.questionId, body.selectedOptionId);
      if (result.error) {
        return res.status(result.status || 400).json({ error: result.error });
      }

      const saved = await activeStore.upsertAssessment(result.assessment, req.userId);
      res.json({
        evaluation: result.evaluation,
        assessment: sanitizeAssessmentForClient(saved)
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/assessments/:assessmentId/complete", async (req, res) => {
    const body = validateBody(CompleteAssessmentRequestSchema, req, res);
    if (!body) return;
    try {
      const existing = await activeStore.getAssessment(req.params.assessmentId, req.userId);
      if (!existing) {
        return res.status(404).json({ error: "Assessment not found." });
      }

      const existingTopics = await activeStore.listTopics(existing.planId, req.userId);
      const result = finalizeAssessmentAttempt({
        assessment: existing,
        existingTopics,
        reviewDate: body.reviewDate,
        policyIntervals: body.policyIntervals
      });

      if (result.error) {
        return res.status(result.status || 400).json({ error: result.error });
      }

      const savedAssessment = await activeStore.upsertAssessment(result.assessment, req.userId);
      const savedAttempt = await activeStore.addAssessmentAttempt(result.attempt, req.userId);

      for (const t of result.updatedTopics) {
        await activeStore.upsertTopic(t, req.userId);
      }
      for (const ma of result.memoryAttempts) {
        await activeStore.addAttempt(ma, req.userId);
      }

      res.json({
        assessment: sanitizeAssessmentForClient(savedAssessment),
        attempt: savedAttempt,
        topicBreakdown: result.topicBreakdown,
        weakTopics: result.weakTopics,
        updatedTopics: result.updatedTopics,
        memoryAttempts: result.memoryAttempts
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/assessments/:assessmentId/retake", async (req, res) => {
    try {
      const existing = await activeStore.getAssessment(req.params.assessmentId, req.userId);
      if (!existing) {
        return res.status(404).json({ error: "Assessment not found." });
      }

      const result = startAssessmentRetake(existing);
      if (result.error) {
        return res.status(result.status || 400).json({ error: result.error });
      }

      const saved = await activeStore.upsertAssessment(result.assessment, req.userId);
      res.json({
        assessment: sanitizeAssessmentForClient(saved)
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch("/api/assessments/:assessmentId/position", async (req, res) => {
    const body = validateBody(UpdateAssessmentPositionSchema, req, res);
    if (!body) return;
    try {
      const existing = await activeStore.getAssessment(req.params.assessmentId, req.userId);
      if (!existing) {
        return res.status(404).json({ error: "Assessment not found." });
      }

      const updated = updateAssessmentPosition(existing, body.currentIndex);
      const saved = await activeStore.upsertAssessment(updated, req.userId);
      res.json({
        assessment: sanitizeAssessmentForClient(saved)
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post("/api/migrate-local", async (req, res) => {
    try {
      const payload = req.body && typeof req.body === "object" ? req.body : {};
      const plans = Array.isArray(payload.plans) ? payload.plans : [];
      const topics = Array.isArray(payload.topics) ? payload.topics : [];
      const attempts = Array.isArray(payload.attempts) ? payload.attempts : [];
      const assessments = Array.isArray(payload.assessments) ? payload.assessments : [];
      const assessmentAttempts = Array.isArray(payload.assessmentAttempts)
        ? payload.assessmentAttempts
        : [];

      const existingPlans = await activeStore.listPlans(req.userId);
      const existingPlanIds = new Set(existingPlans.map(p => p.id));
      let importedPlans = 0;
      for (const p of plans) {
        if (!p?.id || !p?.plan || existingPlanIds.has(p.id)) continue;
        await activeStore.savePlan(p, req.userId);
        existingPlanIds.add(p.id);
        importedPlans++;
      }

      const existingTopics = await activeStore.listTopics(null, req.userId);
      const existingTopicIds = new Set(existingTopics.map(t => t.topicId));
      let importedTopics = 0;
      for (const t of topics) {
        if (!t?.topicId || !t?.planId || !existingPlanIds.has(t.planId) || existingTopicIds.has(t.topicId)) {
          continue;
        }
        await activeStore.upsertTopic(t, req.userId);
        existingTopicIds.add(t.topicId);
        importedTopics++;
      }

      const existingAttempts = await activeStore.listAttempts(null, req.userId);
      const existingAttemptIds = new Set(existingAttempts.map(a => a.attemptId));
      let importedAttempts = 0;
      for (const a of attempts) {
        if (
          !a?.attemptId ||
          !a?.planId ||
          !a?.topicId ||
          !existingPlanIds.has(a.planId) ||
          !existingTopicIds.has(a.topicId) ||
          existingAttemptIds.has(a.attemptId)
        ) {
          continue;
        }
        await activeStore.addAttempt(a, req.userId);
        existingAttemptIds.add(a.attemptId);
        importedAttempts++;
      }

      const existingAssessments = await activeStore.listAssessments(null, req.userId);
      const existingAssessmentIds = new Set(existingAssessments.map(a => a.assessmentId));
      let importedAssessments = 0;
      for (const a of assessments) {
        if (!a?.assessmentId || !a?.planId || !existingPlanIds.has(a.planId) || existingAssessmentIds.has(a.assessmentId)) {
          continue;
        }
        await activeStore.upsertAssessment(a, req.userId);
        existingAssessmentIds.add(a.assessmentId);
        importedAssessments++;
      }

      const existingAssessAttempts = await activeStore.listAssessmentAttempts(null, null, req.userId);
      const existingAssessAttemptIds = new Set(existingAssessAttempts.map(a => a.attemptId));
      let importedAssessmentAttempts = 0;
      for (const a of assessmentAttempts) {
        if (
          !a?.attemptId ||
          !a?.assessmentId ||
          !a?.planId ||
          !existingPlanIds.has(a.planId) ||
          !existingAssessmentIds.has(a.assessmentId) ||
          existingAssessAttemptIds.has(a.attemptId)
        ) {
          continue;
        }
        await activeStore.addAssessmentAttempt(a, req.userId);
        existingAssessAttemptIds.add(a.attemptId);
        importedAssessmentAttempts++;
      }

      res.json({
        migrated: {
          plans: importedPlans,
          topics: importedTopics,
          attempts: importedAttempts,
          assessments: importedAssessments,
          assessmentAttempts: importedAssessmentAttempts
        }
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  return app;
}
