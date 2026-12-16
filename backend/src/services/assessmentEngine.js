import { createAssessmentQuestionSetSchema } from "../schemas/planSchemas.js";
import { AIProviderError } from "./aiProvider.js";
import {
  DEFAULT_INTERVAL_POLICY,
  createTopicRecord,
  normalizeTopicName,
  recordRevisionAttempt
} from "./memoryEngine.js";

export const LEVEL_QUESTION_BOUNDS = {
  task: { min: 3, max: 5, target: 4, maxOutputTokens: 2560 },
  chapter: { min: 5, max: 10, target: 6, maxOutputTokens: 4096 },
  module: { min: 10, max: 15, target: 10, maxOutputTokens: 6144 }
};

export function slugifyUnit(value) {
  return String(value || "unit")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unit";
}

export function buildAssessmentId(planId, level, unitId) {
  return `${planId}::${level}::${unitId}`;
}

export function isTaskRequiredForAssessment(task) {
  return Boolean(task) && task.category !== "revision";
}

export function isTaskEligibleForMcq(task) {
  if (!isTaskRequiredForAssessment(task)) return false;
  const title = String(task.title || "").trim();
  const isAdminOrSetup =
    /^(install|setup|set up|configure|download|create account|prepare workspace)\b/i.test(title) &&
    !/\b(algorithm|complexity|data structure|concept|syntax|class|variable|loop|function|method|array|string)\b/i.test(
      title
    );
  return !isAdminOrSetup;
}

export function isChapterCompleted(milestone) {
  const required = (milestone?.tasks || []).filter(isTaskRequiredForAssessment);
  return required.length > 0 && required.every(t => t.status === "completed");
}

export function groupPlanModules(plan) {
  const byKey = new Map();
  for (const m of plan?.milestones || []) {
    const moduleName = (m.module || m.name || "Module 1").trim();
    const moduleId = `mod-${slugifyUnit(moduleName)}`;
    if (!byKey.has(moduleId)) {
      byKey.set(moduleId, {
        moduleId,
        moduleName,
        chapters: []
      });
    }
    byKey.get(moduleId).chapters.push(m);
  }
  return Array.from(byKey.values());
}

export function isModuleCompleted(moduleGroup) {
  const chapters = moduleGroup?.chapters || [];
  return chapters.length > 0 && chapters.every(isChapterCompleted);
}

/**
 * Extract verified curriculum content for a task, chapter, or module.
 * Never invents topics absent from the stored plan.
 */
export function extractCurriculumSource(plan, level, unitId) {
  const milestones = plan?.milestones || [];

  if (level === "task") {
    for (const ch of milestones) {
      const task = (ch.tasks || []).find(t => t.id === unitId);
      if (task) {
        const topics = Array.from(
          new Set([...(task.topics || []), ...(ch.topics || []).slice(0, 2)].filter(Boolean))
        );
        const contentSignals = [
          task.title,
          task.description,
          ...(task.instructions || []),
          task.practiceActivity,
          ...(task.subtopics || []),
          ...topics
        ].filter(Boolean);

        if (contentSignals.length < 2 && (!task.title || task.title.length < 3)) {
          return {
            valid: false,
            reason: "Insufficient task learning content to generate grounded MCQs."
          };
        }

        return {
          valid: true,
          unitTitle: task.title,
          moduleName: ch.module || ch.name,
          chapterId: ch.id,
          topics: topics.length ? topics : [task.title],
          curriculumSummary: {
            planTitle: plan.title,
            module: ch.module,
            chapter: ch.name,
            taskTitle: task.title,
            description: task.description,
            difficulty: task.difficulty || "beginner",
            topics,
            subtopics: task.subtopics || [],
            instructions: task.instructions || [],
            practiceActivity: task.practiceActivity || "",
            deliverable: task.deliverable || "",
            successCriteria: task.successCriteria || []
          }
        };
      }
    }
    return { valid: false, reason: `Task "${unitId}" was not found in the active plan.` };
  }

  if (level === "chapter") {
    const ch = milestones.find(m => m.id === unitId);
    if (!ch) {
      return { valid: false, reason: `Chapter "${unitId}" was not found in the active plan.` };
    }
    const taskTopics = (ch.tasks || []).flatMap(t => t.topics || []);
    const outlineTopics = (ch.topicOutlines || []).map(o => o.topic);
    const topics = Array.from(new Set([...(ch.topics || []), ...outlineTopics, ...taskTopics].filter(Boolean)));
    const hasTasksOrOutlines = (ch.tasks || []).length > 0 || (ch.topicOutlines || []).length > 0;

    if (!hasTasksOrOutlines && topics.length === 0) {
      return {
        valid: false,
        reason: `Chapter "${ch.name}" has insufficient topics or tasks to generate an assessment.`
      };
    }

    return {
      valid: true,
      unitTitle: ch.name,
      moduleName: ch.module || ch.name,
      chapterId: ch.id,
      topics: topics.length ? topics : [ch.name],
      curriculumSummary: {
        planTitle: plan.title,
        module: ch.module,
        chapterName: ch.name,
        description: ch.description,
        topics,
        topicOutlines: ch.topicOutlines || [],
        tasks: (ch.tasks || []).map(t => ({
          title: t.title,
          description: t.description,
          topics: t.topics || [],
          subtopics: t.subtopics || [],
          practiceActivity: t.practiceActivity || ""
        }))
      }
    };
  }

  if (level === "module") {
    const modules = groupPlanModules(plan);
    const mod = modules.find(m => m.moduleId === unitId);
    if (!mod) {
      return { valid: false, reason: `Module "${unitId}" was not found in the active plan.` };
    }
    const topics = Array.from(
      new Set(
        mod.chapters.flatMap(ch => [
          ...(ch.topics || []),
          ...(ch.topicOutlines || []).map(o => o.topic),
          ...(ch.tasks || []).flatMap(t => t.topics || [])
        ]).filter(Boolean)
      )
    );
    if (mod.chapters.length === 0 || (topics.length === 0 && mod.chapters.every(c => !(c.tasks || []).length))) {
      return {
        valid: false,
        reason: `Module "${mod.moduleName}" has insufficient curriculum content to generate an assessment.`
      };
    }

    return {
      valid: true,
      unitTitle: mod.moduleName,
      moduleName: mod.moduleName,
      chapterId: mod.chapters[0]?.id || null,
      topics: topics.length ? topics : [mod.moduleName],
      curriculumSummary: {
        planTitle: plan.title,
        moduleName: mod.moduleName,
        chapters: mod.chapters.map(ch => ({
          id: ch.id,
          name: ch.name,
          description: ch.description,
          topics: ch.topics || [],
          topicOutlines: ch.topicOutlines || [],
          taskTitles: (ch.tasks || []).map(t => t.title)
        }))
      }
    };
  }

  return { valid: false, reason: `Unsupported assessment level: ${level}` };
}

export function createAssessmentStub({
  planId,
  level,
  unitId,
  unitTitle,
  moduleName,
  chapterId,
  topics = []
}) {
  const assessmentId = buildAssessmentId(planId, level, unitId);
  const now = new Date().toISOString();
  return {
    assessmentId,
    planId,
    level,
    unitId,
    unitTitle,
    moduleName: moduleName || null,
    chapterId: chapterId || null,
    topics,
    status: "not_started",
    questions: [],
    currentAttempt: null,
    attemptsCount: 0,
    lastScorePercent: null,
    weakTopics: [],
    createdAt: now,
    updatedAt: now,
    completedAt: null
  };
}

/**
 * Determine which assessments are eligible after completing a task,
 * returned strictly in order: Task -> Chapter -> Module.
 * Completed assessments are never re-triggered automatically.
 */
export function evaluateAssessmentEligibility({
  planId,
  plan,
  completedTaskId,
  existingAssessments = []
}) {
  const byId = new Map(existingAssessments.map(a => [a.assessmentId, a]));
  const eligible = [];

  let targetChapter = null;
  let targetTask = null;

  for (const ch of plan?.milestones || []) {
    const found = (ch.tasks || []).find(t => t.id === completedTaskId);
    if (found) {
      targetChapter = ch;
      targetTask = found;
      break;
    }
  }

  if (!targetTask || !targetChapter || targetTask.status !== "completed" || !isTaskRequiredForAssessment(targetTask)) {
    return eligible;
  }

  const ensureStub = (level, unitId) => {
    const assessmentId = buildAssessmentId(planId, level, unitId);
    const existing = byId.get(assessmentId);
    if (existing?.status === "completed") {
      return null;
    }
    if (existing) return existing;

    const src = extractCurriculumSource(plan, level, unitId);
    if (!src.valid) return null;

    return createAssessmentStub({
      planId,
      level,
      unitId,
      unitTitle: src.unitTitle,
      moduleName: src.moduleName,
      chapterId: src.chapterId,
      topics: src.topics
    });
  };

  // Level 1: Task Assessment (skip conceptual MCQs for pure setup/admin tasks)
  if (isTaskEligibleForMcq(targetTask)) {
    const taskAssessment = ensureStub("task", targetTask.id);
    if (taskAssessment) eligible.push(taskAssessment);
  }

  // Level 2: Chapter Assessment
  if (isChapterCompleted(targetChapter)) {
    const chapterAssessment = ensureStub("chapter", targetChapter.id);
    if (chapterAssessment) eligible.push(chapterAssessment);
  }

  // Level 3: Module Assessment
  const modules = groupPlanModules(plan);
  const targetModuleName = (targetChapter.module || targetChapter.name || "Module 1").trim();
  const targetModule = modules.find(m => m.moduleId === `mod-${slugifyUnit(targetModuleName)}`);
  if (targetModule && isModuleCompleted(targetModule)) {
    const moduleAssessment = ensureStub("module", targetModule.moduleId);
    if (moduleAssessment) eligible.push(moduleAssessment);
  }

  return eligible;
}

function buildAssessmentPrompt({ level, unitId, source }) {
  const bounds = LEVEL_QUESTION_BOUNDS[level];
  const levelLabel = level === "task" ? "Task Assessment" : level === "chapter" ? "Chapter Assessment" : "Module Assessment";

  return `Generate a ${levelLabel} with EXACTLY ${bounds.target} high-quality multiple-choice questions (must be between ${bounds.min} and ${bounds.max} questions) grounded strictly in the curriculum below.

CURRICULUM SOURCE (${level.toUpperCase()}):
${JSON.stringify(source.curriculumSummary)}

REQUIREMENTS
1. Every question MUST test actual concepts, applications, differences between concepts, problem-solving, or common mistakes from the curriculum source above. Do NOT invent unrelated topics.
2. Every question MUST have:
   - "id": unique string (e.g. "q-001")
   - "unitId": "${unitId}"
   - "topicName": one of the exact topic names from the curriculum (${JSON.stringify(source.topics)})
   - "difficulty": "beginner" | "intermediate" | "advanced"
   - "question": clear, unambiguous question text
   - "options": EXACTLY 4 objects with IDs "A", "B", "C", "D" and plausible distractors
   - "correctOptionId": "A" | "B" | "C" | "D"
   - "hint": short helpful hint without giving away the answer
   - "explanation": clear explanation of why the correct option is right and why wrong options fail
3. Avoid repetitive or obvious questions.
4. Return ONLY valid JSON:
{
  "questions": [ ... ]
}`;
}

/**
 * Generate and cache MCQ questions for an assessment using the existing Gemini provider.
 * Never silently falls back to fake/demo questions when Gemini is unavailable or fails.
 */
export async function generateAssessmentQuestions({ assessment, plan, aiProvider }) {
  if (assessment.questions?.length > 0) {
    return { assessment, cached: true };
  }

  const source = extractCurriculumSource(plan, assessment.level, assessment.unitId);
  if (!source.valid) {
    throw new AIProviderError(source.reason, {
      code: "INSUFFICIENT_CONTENT",
      status: 422,
      retryable: false
    });
  }

  if (!aiProvider?.isConfigured()) {
    throw new AIProviderError(
      "Gemini API is not configured. Add GEMINI_API_KEY in backend/.env to generate assessments.",
      {
        code: "MISSING_API_KEY",
        status: 503,
        retryable: true
      }
    );
  }

  const bounds = LEVEL_QUESTION_BOUNDS[assessment.level];
  const schema = createAssessmentQuestionSetSchema(bounds.min, bounds.max);
  const systemInstruction =
    "You are Prompt2Plan's curriculum assessment engine. Generate rigorous, curriculum-grounded multiple-choice questions. Output ONLY valid JSON.";
  const userPrompt = buildAssessmentPrompt({
    level: assessment.level,
    unitId: assessment.unitId,
    source
  });

  const data = await aiProvider.generateStructuredJson({
    systemInstruction,
    userPrompt,
    schema,
    maxOutputTokens: bounds.maxOutputTokens,
    temperature: 0.25,
    maxRetries: 1
  });

  const normalizedQuestions = data.questions.map((q, idx) => ({
    id: `${assessment.unitId}-q-${String(idx + 1).padStart(2, "0")}`,
    unitId: assessment.unitId,
    chapterId: assessment.chapterId || assessment.unitId,
    topicId: q.topicId || slugifyUnit(q.topicName || q.topic || source.topics[0]),
    topicName: q.topicName || q.topic || source.topics[0] || assessment.unitTitle,
    difficulty: q.difficulty || "beginner",
    question: q.question,
    options: q.options,
    correctOptionId: q.correctOptionId,
    hint: q.hint || "",
    explanation: q.explanation
  }));

  const now = new Date().toISOString();
  const updated = {
    ...assessment,
    questions: normalizedQuestions,
    currentAttempt: assessment.currentAttempt || {
      attemptId: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      startedAt: now,
      currentIndex: 0,
      answers: {}
    },
    status: assessment.status === "completed" ? "completed" : "in_progress",
    updatedAt: now
  };

  return { assessment: updated, cached: false };
}

/**
 * Strip correct answers and explanations for unanswered questions before sending to frontend.
 */
export function sanitizeAssessmentForClient(assessment) {
  if (!assessment) return null;
  const submittedAnswers = assessment.currentAttempt?.answers || {};

  return {
    assessmentId: assessment.assessmentId,
    planId: assessment.planId,
    level: assessment.level,
    unitId: assessment.unitId,
    unitTitle: assessment.unitTitle,
    moduleName: assessment.moduleName,
    chapterId: assessment.chapterId,
    topics: assessment.topics || [],
    status: assessment.status,
    attemptsCount: assessment.attemptsCount || 0,
    lastScorePercent: assessment.lastScorePercent ?? null,
    weakTopics: assessment.weakTopics || [],
    createdAt: assessment.createdAt,
    updatedAt: assessment.updatedAt,
    completedAt: assessment.completedAt || null,
    hasCachedQuestions: (assessment.questions || []).length > 0,
    questions: (assessment.questions || []).map(q => ({
      id: q.id,
      unitId: q.unitId,
      chapterId: q.chapterId || assessment.chapterId || q.unitId,
      topicId: q.topicId,
      topicName: q.topicName,
      difficulty: q.difficulty,
      question: q.question,
      hint: q.hint || "",
      options: q.options
    })),
    currentAttempt: assessment.currentAttempt
      ? {
          attemptId: assessment.currentAttempt.attemptId,
          startedAt: assessment.currentAttempt.startedAt,
          currentIndex: assessment.currentAttempt.currentIndex ?? 0,
          answers: submittedAnswers
        }
      : null
  };
}

/**
 * Evaluate a single MCQ submission on the backend and lock the question in currentAttempt.
 */
export function evaluateAssessmentAnswer(assessment, questionId, selectedOptionId) {
  if (!assessment.questions?.length) {
    return { error: "Assessment questions have not been generated yet.", status: 400 };
  }
  const question = assessment.questions.find(q => q.id === questionId);
  if (!question) {
    return { error: "Question not found in this assessment.", status: 404 };
  }

  const currentAttempt = assessment.currentAttempt || {
    attemptId: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    startedAt: new Date().toISOString(),
    currentIndex: 0,
    answers: {}
  };

  if (currentAttempt.answers?.[questionId]) {
    return { error: "Answer already submitted for this question. Use Retake Assessment to try again.", status: 409 };
  }

  const qIdx = assessment.questions.findIndex(q => q.id === questionId);
  const nextIndex = qIdx >= 0 ? Math.min(assessment.questions.length - 1, qIdx) : currentAttempt.currentIndex || 0;

  const isCorrect = question.correctOptionId === selectedOptionId;
  const correctOption = question.options.find(o => o.id === question.correctOptionId);
  const selectedOption = question.options.find(o => o.id === selectedOptionId);
  const mistakeFeedback = isCorrect
    ? null
    : `You selected "${selectedOption?.id}. ${selectedOption?.text}", which is incorrect. Correct answer is "${correctOption?.id}. ${correctOption?.text}".`;

  const answerRecord = {
    questionId,
    topicName: question.topicName,
    selectedOptionId,
    isCorrect,
    correctOptionId: question.correctOptionId,
    explanation: question.explanation,
    mistakeFeedback,
    answeredAt: new Date().toISOString()
  };

  const nextAssessment = {
    ...assessment,
    status: assessment.status === "completed" ? "completed" : "in_progress",
    currentAttempt: {
      ...currentAttempt,
      currentIndex: nextIndex,
      answers: {
        ...currentAttempt.answers,
        [questionId]: answerRecord
      }
    },
    updatedAt: new Date().toISOString()
  };

  return { assessment: nextAssessment, evaluation: answerRecord };
}

export function updateAssessmentPosition(assessment, currentIndex) {
  const total = (assessment.questions || []).length;
  const bounded = total > 0 ? Math.max(0, Math.min(total - 1, Number(currentIndex))) : 0;
  const currentAttempt = assessment.currentAttempt || {
    attemptId: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    startedAt: new Date().toISOString(),
    currentIndex: bounded,
    answers: {}
  };
  return {
    ...assessment,
    status: assessment.status === "completed" ? "completed" : "in_progress",
    currentAttempt: {
      ...currentAttempt,
      currentIndex: bounded
    },
    updatedAt: new Date().toISOString()
  };
}

/**
 * Score an assessment on the backend, record attempt history, identify weak topics,
 * and feed topic performance into the existing Memory Engine spaced-repetition policy.
 */
export function finalizeAssessmentAttempt({
  assessment,
  existingTopics = [],
  reviewDate = new Date().toISOString(),
  policyIntervals = DEFAULT_INTERVAL_POLICY
}) {
  const questions = assessment.questions || [];
  if (questions.length === 0) {
    return { error: "Cannot complete an assessment with no questions.", status: 400 };
  }

  const answers = assessment.currentAttempt?.answers || {};
  const answeredCount = Object.keys(answers).length;
  if (answeredCount < questions.length) {
    return {
      error: `Please answer all ${questions.length} questions before completing (${answeredCount}/${questions.length} answered).`,
      status: 400
    };
  }

  let correctAnswers = 0;
  const byTopic = new Map();

  for (const q of questions) {
    const ans = answers[q.id];
    const isCorrect = Boolean(ans?.isCorrect);
    if (isCorrect) correctAnswers++;

    const topicKey = normalizeTopicName(q.topicName || assessment.unitTitle);
    if (!byTopic.has(topicKey)) {
      byTopic.set(topicKey, {
        topicName: q.topicName || assessment.unitTitle,
        total: 0,
        correct: 0,
        incorrect: 0
      });
    }
    const bucket = byTopic.get(topicKey);
    bucket.total += 1;
    if (isCorrect) bucket.correct += 1;
    else bucket.incorrect += 1;
  }

  const totalQuestions = questions.length;
  const incorrectAnswers = totalQuestions - correctAnswers;
  const scorePercent = Math.round((correctAnswers / totalQuestions) * 100);

  const weakTopics = [];
  const topicBreakdown = [];
  const topicLookup = new Map(existingTopics.map(t => [normalizeTopicName(t.topicName), t]));
  const updatedTopics = [];
  const memoryAttempts = [];

  for (const [topicKey, stats] of byTopic.entries()) {
    const topicAccuracy = stats.correct / stats.total;
    const accuracyPercent = Math.round(topicAccuracy * 100);
    topicBreakdown.push({
      topicName: stats.topicName,
      total: stats.total,
      correct: stats.correct,
      incorrect: stats.incorrect,
      accuracyPercent
    });
    if (topicAccuracy < 0.7 || (stats.incorrect > 0 && topicAccuracy < 0.8)) {
      weakTopics.push({
        topicName: stats.topicName,
        accuracyPercent,
        incorrectCount: stats.incorrect
      });
    }

    let topicRecord = topicLookup.get(topicKey);
    if (!topicRecord) {
      const created = createTopicRecord({
        existingTopics: [...existingTopics, ...updatedTopics],
        topicName: stats.topicName,
        sourceTaskId: assessment.level === "task" ? assessment.unitId : `${assessment.unitId}-${topicKey}`,
        learnedAt: reviewDate,
        policyIntervals
      });
      topicRecord = { ...created.topic, planId: assessment.planId };
    }

    const { updatedTopic, attempt: memAttempt } = recordRevisionAttempt({
      topic: topicRecord,
      method: assessment.level === "task" ? "active_recall" : "interleaving",
      questionsAttempted: stats.total,
      correctAnswers: stats.correct,
      partialAnswers: 0,
      incorrectAnswers: stats.incorrect,
      reviewDate,
      policyIntervals
    });

    const syncedTopic = { ...updatedTopic, planId: assessment.planId };
    updatedTopics.push(syncedTopic);
    memoryAttempts.push({ ...memAttempt, planId: assessment.planId });
  }

  const attempt = {
    attemptId: assessment.currentAttempt?.attemptId || `att-${Date.now().toString(36)}`,
    assessmentId: assessment.assessmentId,
    planId: assessment.planId,
    level: assessment.level,
    unitId: assessment.unitId,
    unitTitle: assessment.unitTitle,
    completedAt: reviewDate,
    totalQuestions,
    correctAnswers,
    incorrectAnswers,
    scorePercent,
    topicBreakdown,
    weakTopics,
    answers
  };

  const completedAssessment = {
    ...assessment,
    status: "completed",
    attemptsCount: (assessment.attemptsCount || 0) + 1,
    lastScorePercent: scorePercent,
    weakTopics,
    completedAt: reviewDate,
    updatedAt: reviewDate,
    currentAttempt: null
  };

  return {
    assessment: completedAssessment,
    attempt,
    topicBreakdown,
    weakTopics,
    updatedTopics,
    memoryAttempts
  };
}

export function startAssessmentRetake(assessment) {
  if (!assessment.questions?.length) {
    return { error: "No cached questions found to retake.", status: 400 };
  }
  const now = new Date().toISOString();
  return {
    assessment: {
      ...assessment,
      status: "in_progress",
      currentAttempt: {
        attemptId: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        startedAt: now,
        currentIndex: 0,
        answers: {}
      },
      updatedAt: now
    }
  };
}
