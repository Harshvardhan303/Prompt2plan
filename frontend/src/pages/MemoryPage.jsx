import { useState } from "react";
import { api } from "../services/api";

export default function MemoryPage({
  activePlanRecord,
  topics,
  attempts,
  memoryStats,
  assessments = [],
  assessmentAttempts = [],
  onOpenAssessment,
  onStartTopicRevision,
  onTopicsReplaced
}) {
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function handleRescheduleOverdue() {
    if (!activePlanRecord) return;
    setError("");
    setNotice("");
    try {
      const res = await api.rescheduleMissedRevisions({
        planId: activePlanRecord.id,
        dailyCapacityMinutes: activePlanRecord.plan?.dailyMinutes || 120
      });
      if (res.updatedTopics) {
        onTopicsReplaced(res.updatedTopics);
      }
      setNotice(`Rescheduled ${res.rescheduledCount} overdue revision(s).`);
    } catch (err) {
      setError(err.message);
    }
  }

  const pendingCount = assessments.filter(a => a.status !== "completed").length;

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Memory &amp; Retention</h1>
          <p className="muted">
            MCQ assessments, spaced-repetition intervals, and topic recall history.
          </p>
        </div>
        {memoryStats.dueTodayCount > 0 && (
          <button type="button" className="btn-secondary" onClick={handleRescheduleOverdue}>
            Reschedule Overdue
          </button>
        )}
      </header>

      <section className="stat-strip">
        <div className="stat-cell">
          <span>Topics Learned</span>
          <strong>{memoryStats.topicsLearned}</strong>
        </div>
        <div className="stat-cell">
          <span>Pending Assessments</span>
          <strong>{pendingCount}</strong>
        </div>
        <div className="stat-cell">
          <span>Revisions Due</span>
          <strong>{memoryStats.dueTodayCount}</strong>
        </div>
        <div className="stat-cell">
          <span>Quiz Accuracy</span>
          <strong>{memoryStats.quizAccuracyPercent !== null ? `${memoryStats.quizAccuracyPercent}%` : "—"}</strong>
        </div>
      </section>

      {error && <div className="notice error">{error}</div>}
      {notice && <div className="notice success">{notice}</div>}

      {topics.length === 0 && assessments.length === 0 ? (
        <div className="empty-box surface">
          <h2>No Assessments or Topics Yet</h2>
          <p className="muted">
            Complete a learning task in Overview or My Plans to record topics and queue assessments.
          </p>
        </div>
      ) : (
        <>
          {assessments.length > 0 && (
            <section className="surface">
              <div className="section-head">
                <h2>Task, Chapter &amp; Module Assessments</h2>
              </div>
              <div className="list-stack">
                {assessments.map(a => (
                  <div key={a.assessmentId} className="list-row">
                    <div>
                      <div className="row-title">
                        <span className="pill">{a.level}</span> {a.unitTitle}
                      </div>
                      <div className="muted small">
                        Status: {a.status.replace("_", " ")}
                        {a.lastScorePercent !== null && ` · Score: ${a.lastScorePercent}%`}
                        {a.attemptsCount > 0 && ` · Attempts: ${a.attemptsCount}`}
                      </div>
                      {a.weakTopics?.length > 0 && (
                        <div className="muted small">
                          Weak concepts: {a.weakTopics.map(w => `${w.topicName} (${w.accuracyPercent}%)`).join(", ")}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn-secondary small"
                      onClick={() => onOpenAssessment(a)}
                    >
                      {a.status === "completed"
                        ? "Review Results / Retake"
                        : a.status === "in_progress"
                        ? "Resume Assessment"
                        : "Start Assessment"}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {topics.length > 0 && (
            <section className="surface">
              <div className="section-head">
                <h2>Topics &amp; Spaced Repetition</h2>
              </div>
              <div className="list-stack">
                {memoryStats.topicPerformance.map(t => (
                  <div key={t.topicId} className="list-row">
                    <div>
                      <div className="row-title">{t.topicName}</div>
                      <div className="muted small">
                        State: {t.status.replace("_", " ")} · Interval: {t.reviewIntervalDays}d · Next review:{" "}
                        {String(t.nextReviewAt).slice(0, 10)}
                        {t.lastRecallScorePercent !== null && ` · Last quiz: ${t.lastRecallScorePercent}%`}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary small"
                      onClick={() => onStartTopicRevision(t)}
                    >
                      Review MCQ
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {(assessmentAttempts.length > 0 || attempts.length > 0) && (
            <section className="surface">
              <div className="section-head">
                <h2>Attempt History</h2>
              </div>
              <ul className="compact-list">
                {[...assessmentAttempts].reverse().slice(0, 12).map(att => (
                  <li key={att.attemptId}>
                    {String(att.completedAt).slice(0, 10)} · <strong>[{att.level}] {att.unitTitle}</strong> —{" "}
                    <strong>{att.scorePercent}%</strong> ({att.correctAnswers}/{att.totalQuestions})
                  </li>
                ))}
                {[...attempts].reverse().slice(0, 12).map(a => (
                  <li key={a.attemptId}>
                    {String(a.revisionDate).slice(0, 10)} · <strong>[revision] {a.topicName}</strong> —{" "}
                    <strong>{Math.round(a.recallScore * 100)}%</strong> ({a.correctAnswers}/{a.questionsAttempted})
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
