import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateNextRevision,
  computeMemoryStats,
  createTopicRecord,
  recordRevisionAttempt,
  rescheduleMissedRevisions,
  selectInterleavedTopics
} from "../src/services/memoryEngine.js";

test("createTopicRecord creates topic in learning state and prevents duplicates", () => {
  const first = createTopicRecord({
    existingTopics: [],
    topicName: "Java HashMap",
    sourceTaskId: "task-001",
    learnedAt: "2026-12-01T10:00:00.000Z"
  });
  assert.equal(first.created, true);
  assert.equal(first.topic.status, "learning");
  assert.equal(first.topic.reviewIntervalDays, 1);
  assert.equal(first.topic.nextReviewAt.slice(0, 10), "2026-12-02");

  const dup = createTopicRecord({
    existingTopics: [first.topic],
    topicName: "java hashmap",
    sourceTaskId: "task-099"
  });
  assert.equal(dup.created, false);
});

test("calculateNextRevision shortens interval on poor recall and extends on strong recall", () => {
  const poor = calculateNextRevision({
    currentIntervalDays: 7,
    reviewCount: 2,
    recallScore: 0.3,
    reviewDate: "2026-12-10T00:00:00.000Z"
  });
  assert.equal(poor.nextIntervalDays, 1);
  assert.equal(poor.status, "needs_revision");

  const strong = calculateNextRevision({
    currentIntervalDays: 3,
    reviewCount: 1,
    recallScore: 0.9,
    reviewDate: "2026-12-10T00:00:00.000Z"
  });
  assert.equal(strong.nextIntervalDays, 7);
  assert.equal(strong.nextReviewAt.slice(0, 10), "2026-12-17");
});

test("recordRevisionAttempt and computeMemoryStats calculate real quiz accuracy", () => {
  const { topic } = createTopicRecord({
    existingTopics: [],
    topicName: "Binary Search",
    sourceTaskId: "task-004",
    learnedAt: "2026-12-01T00:00:00.000Z"
  });

  const { updatedTopic, attempt } = recordRevisionAttempt({
    topic,
    questionsAttempted: 4,
    correctAnswers: 3,
    partialAnswers: 0,
    incorrectAnswers: 1,
    reviewDate: "2026-12-02T00:00:00.000Z"
  });

  assert.equal(attempt.recallScore, 0.75);
  assert.equal(updatedTopic.reviewCount, 1);

  const stats = computeMemoryStats([updatedTopic], [attempt], "2026-12-02T00:00:00.000Z");
  assert.equal(stats.topicsLearned, 1);
  assert.equal(stats.completedRevisionSessions, 1);
  assert.equal(stats.quizAccuracyPercent, 75);
});

test("rescheduleMissedRevisions caps daily load and avoids unlimited backlog", () => {
  const topics = [1, 2, 3, 4].map(i => ({
    topicId: `t-${i}`,
    topicName: `Topic ${i}`,
    nextReviewAt: "2026-12-01T00:00:00.000Z",
    lastRecallScore: i * 0.2
  }));

  const res = rescheduleMissedRevisions({
    topics,
    currentDateIso: "2026-12-10T00:00:00.000Z",
    dailyCapacityMinutes: 60,
    existingDailyMinutes: 40, // only 20 min free today -> 1 revision today
    revisionMinutesPerTopic: 20,
    maxRevisionsPerDay: 2
  });

  assert.equal(res.rescheduledCount, 4);
  const todayCount = res.updatedTopics.filter(t => t.nextReviewAt.slice(0, 10) === "2026-12-10").length;
  assert.equal(todayCount, 1);
});

test("selectInterleavedTopics respects prerequisites", () => {
  const t1 = { topicId: "t1", topicName: "Arrays", learnedAt: "2026-12-01T00:00:00.000Z", reviewCount: 1 };
  const t2 = { topicId: "t2", topicName: "HashMap", learnedAt: "2026-12-02T00:00:00.000Z", prerequisiteTopicIds: ["t1"], reviewCount: 0 };
  const t3 = { topicId: "t3", topicName: "Graphs", learnedAt: "2026-12-05T00:00:00.000Z", reviewCount: 0 };

  const related = selectInterleavedTopics([t1, t2, t3], "t2");
  assert.equal(related.length, 1);
  assert.equal(related[0].topicId, "t1");
});
