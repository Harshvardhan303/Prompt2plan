import { RecallSetSchema, FeynmanFeedbackSchema } from "../schemas/planSchemas.js";

export const DEFAULT_INTERVAL_POLICY = [1, 3, 7, 14, 30];

export function addDaysIso(isoDate, days) {
  const base = new Date(isoDate || new Date().toISOString());
  const next = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return next.toISOString();
}

export function toDateKey(isoDate) {
  return String(isoDate || new Date().toISOString()).slice(0, 10);
}

export function normalizeTopicName(name) {
  return String(name || "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Create a TopicRecord from a completed learning task without duplicating existing topics.
 * Note: Learning completion and demonstrated recall are separate states;
 * a newly created topic starts with status "learning", never "mastered".
 */
export function createTopicRecord({
  existingTopics = [],
  topicName,
  sourceTaskId,
  learnedAt = new Date().toISOString(),
  prerequisiteTopicIds = [],
  policyIntervals = DEFAULT_INTERVAL_POLICY
}) {
  const normalized = normalizeTopicName(topicName);
  const duplicate = existingTopics.find(
    t => t.sourceTaskId === sourceTaskId || normalizeTopicName(t.topicName) === normalized
  );
  if (duplicate) {
    return { created: false, topic: duplicate };
  }

  const initialInterval = policyIntervals[0] ?? 1;
  const topic = {
    topicId: `topic-${String(existingTopics.length + 1).padStart(3, "0")}-${Date.now().toString(36).slice(-4)}`,
    topicName: String(topicName).trim(),
    sourceTaskId,
    prerequisiteTopicIds,
    learnedAt,
    lastReviewedAt: null,
    nextReviewAt: addDaysIso(learnedAt, initialInterval),
    reviewIntervalDays: initialInterval,
    reviewCount: 0,
    lastRecallScore: null,
    status: "learning"
  };

  return { created: true, topic };
}

/**
 * Calculate the next revision interval and date based on configurable policy
 * and actual recall performance.
 * - Poor recall (< 0.5): schedule earlier revision (1 day)
 * - Partial recall (0.5 <= score < 0.8): retain shorter interval
 * - Strong recall (>= 0.8): extend interval along policy
 */
export function calculateNextRevision({
  currentIntervalDays = 1,
  reviewCount = 0,
  recallScore,
  reviewDate = new Date().toISOString(),
  policyIntervals = DEFAULT_INTERVAL_POLICY
}) {
  let nextIntervalDays;
  let status = "reviewing";

  if (recallScore < 0.5) {
    nextIntervalDays = policyIntervals[0] ?? 1;
    status = "needs_revision";
  } else if (recallScore < 0.8) {
    nextIntervalDays = Math.max(policyIntervals[0] ?? 1, currentIntervalDays);
    status = "reviewing";
  } else {
    const nextIdx = policyIntervals.findIndex(v => v > currentIntervalDays);
    if (nextIdx >= 0) {
      nextIntervalDays = policyIntervals[nextIdx];
    } else {
      nextIntervalDays = Math.min(90, Math.round(currentIntervalDays * 1.8));
    }
    status = reviewCount + 1 >= 3 && nextIntervalDays >= 14 ? "retained" : "reviewing";
  }

  return {
    nextIntervalDays,
    nextReviewAt: addDaysIso(reviewDate, nextIntervalDays),
    status
  };
}

/**
 * Record a revision attempt and update the topic record deterministically.
 */
export function recordRevisionAttempt({
  topic,
  method = "active_recall",
  questionsAttempted,
  correctAnswers,
  partialAnswers = 0,
  incorrectAnswers,
  userExplanation = "",
  reviewDate = new Date().toISOString(),
  policyIntervals = DEFAULT_INTERVAL_POLICY
}) {
  const total = Math.max(1, Number(questionsAttempted));
  const weightedCorrect = Number(correctAnswers) + Number(partialAnswers) * 0.5;
  const recallScore = Math.max(0, Math.min(1, Number((weightedCorrect / total).toFixed(2))));

  const { nextIntervalDays, nextReviewAt, status } = calculateNextRevision({
    currentIntervalDays: topic.reviewIntervalDays,
    reviewCount: topic.reviewCount,
    recallScore,
    reviewDate,
    policyIntervals
  });

  const updatedTopic = {
    ...topic,
    lastReviewedAt: reviewDate,
    nextReviewAt,
    reviewIntervalDays: nextIntervalDays,
    reviewCount: topic.reviewCount + 1,
    lastRecallScore: recallScore,
    status
  };

  const attempt = {
    attemptId: `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    topicId: topic.topicId,
    topicName: topic.topicName,
    revisionDate: reviewDate,
    method,
    questionsAttempted: total,
    correctAnswers: Number(correctAnswers),
    partialAnswers: Number(partialAnswers),
    incorrectAnswers: Number(incorrectAnswers),
    recallScore,
    userExplanation,
    nextScheduledReviewAt: nextReviewAt
  };

  return { updatedTopic, attempt };
}

/**
 * Get topics due for revision on or before targetDateIso.
 */
export function getDueRevisions(topics = [], targetDateIso = new Date().toISOString()) {
  const targetKey = toDateKey(targetDateIso);
  return topics
    .filter(t => toDateKey(t.nextReviewAt) <= targetKey)
    .sort((a, b) => toDateKey(a.nextReviewAt).localeCompare(toDateKey(b.nextReviewAt)));
}

/**
 * Reschedule missed/overdue revisions without creating an unlimited backlog
 * or exceeding daily study capacity.
 */
export function rescheduleMissedRevisions({
  topics = [],
  currentDateIso = new Date().toISOString(),
  dailyCapacityMinutes = 120,
  existingDailyMinutes = 0,
  revisionMinutesPerTopic = 20,
  maxRevisionsPerDay = 2
}) {
  const todayKey = toDateKey(currentDateIso);
  const availableToday = Math.max(0, dailyCapacityMinutes - existingDailyMinutes);
  const maxTodayByCapacity = Math.floor(availableToday / revisionMinutesPerTopic);
  const todayCap = Math.min(maxRevisionsPerDay, maxTodayByCapacity);

  const overdue = topics
    .filter(t => toDateKey(t.nextReviewAt) < todayKey)
    .sort((a, b) => (a.lastRecallScore ?? 0) - (b.lastRecallScore ?? 0)); // Weakest first

  const rescheduled = [];
  const conflicts = [];

  overdue.forEach((topic, idx) => {
    const dayOffset = todayCap > 0 ? Math.floor(idx / Math.max(1, todayCap)) : Math.floor(idx / maxRevisionsPerDay) + 1;
    const nextDate = addDaysIso(currentDateIso, dayOffset);
    if (dayOffset > 0 && idx < maxRevisionsPerDay) {
      conflicts.push(
        `Today's schedule has ${availableToday} min free; "${topic.topicName}" revision moved to day +${dayOffset}.`
      );
    }
    rescheduled.push({
      ...topic,
      nextReviewAt: nextDate
    });
  });

  const rescheduledById = new Map(rescheduled.map(t => [t.topicId, t]));
  const updatedTopics = topics.map(t => rescheduledById.get(t.topicId) || t);

  return { updatedTopics, rescheduledCount: rescheduled.length, conflicts };
}

/**
 * Select related learned topics for interleaved mixed practice while respecting prerequisites.
 */
export function selectInterleavedTopics(topics = [], targetTopicId, maxRelated = 3) {
  const target = topics.find(t => t.topicId === targetTopicId);
  if (!target) return [];

  const targetTime = new Date(target.learnedAt).getTime();
  return topics
    .filter(t => t.topicId !== targetTopicId)
    // Respect prerequisite knowledge: only mix topics learned on/before target or explicit prerequisites
    .filter(t => {
      const isPrereq = (target.prerequisiteTopicIds || []).includes(t.topicId);
      const learnedEarlier = new Date(t.learnedAt).getTime() <= targetTime;
      return isPrereq || learnedEarlier || t.reviewCount > 0;
    })
    .slice(0, maxRelated);
}

/**
 * Compute real Memory & Retention dashboard statistics from stored topics and attempts.
 * Never fabricates statistics or claims a scientifically validated retention percentage.
 */
export function computeMemoryStats(topics = [], attempts = [], todayIso = new Date().toISOString()) {
  const todayKey = toDateKey(todayIso);
  const dueToday = topics.filter(t => toDateKey(t.nextReviewAt) <= todayKey);
  const upcoming = topics.filter(t => toDateKey(t.nextReviewAt) > todayKey);

  const totalQuestions = attempts.reduce((s, a) => s + Number(a.questionsAttempted || 0), 0);
  const totalWeightedCorrect = attempts.reduce(
    (s, a) => s + Number(a.correctAnswers || 0) + Number(a.partialAnswers || 0) * 0.5,
    0
  );
  const quizAccuracy = totalQuestions > 0 ? Math.round((totalWeightedCorrect / totalQuestions) * 100) : null;

  const weakTopics = topics.filter(
    t => t.status === "needs_revision" || (t.lastRecallScore !== null && t.lastRecallScore < 0.7)
  );

  const topicPerformance = topics.map(t => {
    const topicAttempts = attempts.filter(a => a.topicId === t.topicId);
    const avgScore = topicAttempts.length
      ? Math.round(
          (topicAttempts.reduce((s, a) => s + Number(a.recallScore || 0), 0) / topicAttempts.length) * 100
        )
      : null;
    return {
      topicId: t.topicId,
      topicName: t.topicName,
      status: t.status,
      reviewCount: t.reviewCount,
      reviewIntervalDays: t.reviewIntervalDays,
      nextReviewAt: t.nextReviewAt,
      lastRecallScorePercent: t.lastRecallScore !== null ? Math.round(t.lastRecallScore * 100) : null,
      averageQuizAccuracyPercent: avgScore,
      attemptsCount: topicAttempts.length
    };
  });

  return {
    topicsLearned: topics.length,
    dueTodayCount: dueToday.length,
    upcomingCount: upcoming.length,
    completedRevisionSessions: attempts.length,
    quizAccuracyPercent: quizAccuracy,
    weakTopicsCount: weakTopics.length,
    weakTopics,
    dueToday,
    upcoming,
    topicPerformance,
    recentHistory: [...attempts].reverse().slice(0, 20)
  };
}

function demoRecallQuestions(topicId, topicName, relatedTopics = [], interleave = false) {
  const mixedTopic = interleave && relatedTopics.length ? relatedTopics[0] : topicName;
  return {
    questions: [
      {
        id: "q-001",
        topicId,
        topicName,
        difficulty: "beginner",
        question: `What is the primary purpose of "${topicName}" when solving structured problems?`,
        options: [
          { id: "A", text: `To organize data or logic efficiently using ${topicName} principles` },
          { id: "B", text: "To skip input validation and edge-case checks" },
          { id: "C", text: "To eliminate the need for any time or space complexity analysis" },
          { id: "D", text: "To replace all control flow and modular functions" }
        ],
        correctOptionId: "A",
        hint: "Think about why this concept exists and what problem it solves.",
        explanation: `${topicName} provides a structured mechanism to organize logic or data efficiently while respecting constraints.`
      },
      {
        id: "q-002",
        topicId,
        topicName,
        difficulty: "intermediate",
        question: `Which practice best prevents common mistakes when applying "${topicName}"?`,
        options: [
          { id: "A", text: "Assuming all inputs are non-empty and already sorted" },
          { id: "B", text: "Testing boundary conditions, empty inputs, and complexity trade-offs" },
          { id: "C", text: "Ignoring off-by-one or null/empty edge cases" },
          { id: "D", text: "Hardcoding a single sample output" }
        ],
        correctOptionId: "B",
        hint: "Consider what fails first in real-world test cases.",
        explanation: "Boundary conditions, empty inputs, and complexity trade-offs are the most frequent sources of bugs."
      },
      {
        id: "q-003",
        topicId,
        topicName,
        difficulty: "intermediate",
        question:
          interleave && relatedTopics.length
            ? `Interleaved scenario: How does "${topicName}" complement "${mixedTopic}" in a practical workflow?`
            : `When evaluating a solution built with "${topicName}", what should you verify first?`,
        options: [
          { id: "A", text: "Only whether the code compiles without warnings" },
          { id: "B", text: "That variable names are as short as possible" },
          {
            id: "C",
            text:
              interleave && relatedTopics.length
                ? `Using ${topicName} and ${mixedTopic} together when each handles a distinct sub-problem`
                : "Correctness on edge cases and adherence to expected time/space constraints"
          },
          { id: "D", text: "Removing all comments and test assertions" }
        ],
        correctOptionId: "C",
        hint: "Focus on correctness and how concepts fit together.",
        explanation:
          interleave && relatedTopics.length
            ? `Combining ${topicName} with ${mixedTopic} is effective when each handles a distinct responsibility cleanly.`
            : "Verifying edge-case correctness alongside time/space constraints confirms the solution is reliable."
      }
    ]
  };
}

export function sanitizeQuestionsForClient(questions = []) {
  return questions.map(q => ({
    id: q.id,
    topicId: q.topicId,
    topicName: q.topicName || q.topic || "Topic",
    difficulty: q.difficulty || "beginner",
    question: q.question,
    hint: q.hint || "",
    options: q.options
  }));
}

export function evaluateMcqAnswer(session, questionId, selectedOptionId) {
  const question = (session.questions || []).find(q => q.id === questionId);
  if (!question) {
    return { error: "Question not found in this quiz session.", status: 404 };
  }
  if (session.answers?.[questionId]) {
    return { error: "Answer already submitted for this question. Restart quiz to retry.", status: 409 };
  }

  const isCorrect = question.correctOptionId === selectedOptionId;
  const correctOption = question.options.find(o => o.id === question.correctOptionId);
  const selectedOption = question.options.find(o => o.id === selectedOptionId);

  const mistakeFeedback = isCorrect
    ? null
    : `You selected "${selectedOption?.id}. ${selectedOption?.text}", which is incorrect. Review why "${correctOption?.id}. ${correctOption?.text}" is the right choice.`;

  return {
    questionId,
    selectedOptionId,
    isCorrect,
    correctOptionId: question.correctOptionId,
    explanation: question.explanation,
    mistakeFeedback
  };
}

export async function generateRecallQuestions({
  topicId,
  topicName,
  studyContext = "",
  relatedTopics = [],
  interleave = false,
  aiProvider,
  useDemo = false
}) {
  if (useDemo || !aiProvider?.isConfigured()) {
    return { ...demoRecallQuestions(topicId, topicName, relatedTopics, interleave), mode: "demo" };
  }

  const mixInstruction =
    interleave && relatedTopics.length > 0
      ? `Mix 2 questions focused on "${topicName}" and 3 interleaved questions connecting "${topicName}" with these already-learned topics: ${relatedTopics.join(", ")}.`
      : `Focus all 5 questions on "${topicName}".`;

  const systemInstruction =
    "You are an evidence-based MCQ assessment designer. Generate challenging, non-trivial multiple-choice questions that test conceptual understanding, practical application, differences between concepts, and common mistakes. Output ONLY valid JSON.";
  const userPrompt = `Generate 5 multiple-choice questions (MCQs) for the topic: "${topicName}" (topicId: "${topicId}").
Context: ${studyContext || "General learning plan"}
${mixInstruction}

RULES
1. Every question MUST have exactly 4 options with IDs "A", "B", "C", "D".
2. Exactly ONE option must be correct (correctOptionId: "A" | "B" | "C" | "D").
3. Avoid trivial or obvious distractors; make all 4 options plausible.
4. Include a short optional hint (without giving away the answer), a clear explanation, and difficulty ("beginner" | "intermediate" | "advanced").
5. Return ONLY valid JSON:
{
  "questions": [
    {
      "id": "question-001",
      "topicId": "${topicId}",
      "topicName": "${topicName}",
      "difficulty": "beginner",
      "question": "Clear question text",
      "options": [
        { "id": "A", "text": "Option A" },
        { "id": "B", "text": "Option B" },
        { "id": "C", "text": "Option C" },
        { "id": "D", "text": "Option D" }
      ],
      "correctOptionId": "B",
      "hint": "Optional short hint",
      "explanation": "Why B is correct and why common alternatives fail."
    }
  ]
}`;

  const data = await aiProvider.generateStructuredJson({
    systemInstruction,
    userPrompt,
    schema: RecallSetSchema,
    maxOutputTokens: 3072,
    temperature: 0.3,
    maxRetries: 1
  });

  const normalized = data.questions.map((q, idx) => ({
    ...q,
    id: q.id || `question-${String(idx + 1).padStart(3, "0")}`,
    topicId: q.topicId || topicId,
    topicName: q.topicName || q.topic || topicName
  }));

  return { questions: normalized, mode: "live" };
}

function demoFeynmanFeedback(topicName, userExplanation) {
  const words = String(userExplanation || "").trim().split(/\s+/).filter(Boolean);
  const short = words.length < 25;
  return {
    clarityLevel: short ? "needs_work" : "developing",
    missingConcepts: short
      ? [`Concrete example of ${topicName}`, "Why it matters or when to use it"]
      : ["Edge cases or limitations"],
    unclearParts: short
      ? ["Your explanation is very brief; expand on how it works step by step."]
      : [],
    simplerExplanation: `${topicName} can be thought of as a structured way to solve a recurring problem: identify the inputs, apply the core rule step-by-step, and verify the result against edge cases.`,
    reviewSuggestions: [
      `Add a 2-sentence real-world analogy for ${topicName}.`,
      "Walk through one small example from start to finish."
    ],
    note: "Demo learning assistance — not a guaranteed measurement of understanding."
  };
}

export async function evaluateFeynmanExplanation({
  topicName,
  userExplanation,
  studyContext = "",
  aiProvider,
  useDemo = false
}) {
  if (useDemo || !aiProvider?.isConfigured()) {
    return { ...demoFeynmanFeedback(topicName, userExplanation), mode: "demo" };
  }

  const systemInstruction =
    "You are a Feynman-technique learning coach. Help the user simplify explanations and spot gaps. Present feedback strictly as learning assistance, never as a guaranteed measurement of mastery.";
  const userPrompt = `Topic: "${topicName}"
Context: ${studyContext || "General"}
User's plain-language explanation:
"${userExplanation}"

Analyze the explanation and return ONLY valid JSON:
{
  "clarityLevel": "needs_work" | "developing" | "clear",
  "missingConcepts": ["concept 1"],
  "unclearParts": ["part that is jargon-heavy or vague"],
  "simplerExplanation": "a clearer, beginner-friendly explanation",
  "reviewSuggestions": ["what to review next"],
  "note": "AI-generated learning assistance, not a guaranteed measurement of understanding."
}`;

  const data = await aiProvider.generateStructuredJson({
    systemInstruction,
    userPrompt,
    schema: FeynmanFeedbackSchema,
    maxOutputTokens: 1536,
    temperature: 0.3
  });

  return { ...data, mode: "live" };
}
