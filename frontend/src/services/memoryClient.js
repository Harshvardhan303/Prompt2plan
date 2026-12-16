export const DEFAULT_POLICY = [1, 3, 7, 14, 30];

export function toDateKey(iso) {
  return String(iso || new Date().toISOString()).slice(0, 10);
}

export function addDaysIso(iso, days) {
  const base = new Date(iso || new Date().toISOString());
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

export function computeLocalMemoryStats(topics = [], attempts = [], todayIso = new Date().toISOString()) {
  const todayKey = toDateKey(todayIso);
  const dueToday = topics.filter(t => toDateKey(t.nextReviewAt) <= todayKey);
  const upcoming = topics.filter(t => toDateKey(t.nextReviewAt) > todayKey);

  const totalQuestions = attempts.reduce((s, a) => s + Number(a.questionsAttempted || 0), 0);
  const totalWeighted = attempts.reduce(
    (s, a) => s + Number(a.correctAnswers || 0) + Number(a.partialAnswers || 0) * 0.5,
    0
  );
  const quizAccuracyPercent = totalQuestions > 0 ? Math.round((totalWeighted / totalQuestions) * 100) : null;

  const weakTopics = topics.filter(
    t => t.status === "needs_revision" || (t.lastRecallScore !== null && t.lastRecallScore < 0.7)
  );

  const topicPerformance = topics.map(t => {
    const topicAttempts = attempts.filter(a => a.topicId === t.topicId);
    const avg = topicAttempts.length
      ? Math.round((topicAttempts.reduce((s, a) => s + Number(a.recallScore || 0), 0) / topicAttempts.length) * 100)
      : null;
    return {
      ...t,
      lastRecallScorePercent: t.lastRecallScore !== null ? Math.round(t.lastRecallScore * 100) : null,
      averageQuizAccuracyPercent: avg,
      attemptsCount: topicAttempts.length
    };
  });

  return {
    topicsLearned: topics.length,
    dueTodayCount: dueToday.length,
    upcomingCount: upcoming.length,
    completedRevisionSessions: attempts.length,
    quizAccuracyPercent,
    weakTopicsCount: weakTopics.length,
    weakTopics,
    dueToday,
    upcoming,
    topicPerformance,
    recentHistory: [...attempts].reverse().slice(0, 20)
  };
}

export function createLocalTopicIfMissing(topics, { planId, topicName, sourceTaskId, learnedAt = new Date().toISOString(), policy = DEFAULT_POLICY }) {
  const norm = String(topicName || "").trim().toLowerCase().replace(/\s+/g, " ");
  const existing = topics.find(
    t => t.sourceTaskId === sourceTaskId || String(t.topicName || "").trim().toLowerCase().replace(/\s+/g, " ") === norm
  );
  if (existing) return { created: false, topic: existing, topics };

  const interval = policy[0] ?? 1;
  const newTopic = {
    topicId: `topic-${String(topics.length + 1).padStart(3, "0")}-${Date.now().toString(36).slice(-4)}`,
    planId,
    topicName: String(topicName).trim(),
    sourceTaskId,
    learnedAt,
    lastReviewedAt: null,
    nextReviewAt: addDaysIso(learnedAt, interval),
    reviewIntervalDays: interval,
    reviewCount: 0,
    lastRecallScore: null,
    status: "learning"
  };

  return { created: true, topic: newTopic, topics: [...topics, newTopic] };
}
