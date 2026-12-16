import { useEffect, useState } from "react";
import { api } from "../services/api";

const LEVEL_LABELS = {
  task: "Task Assessment",
  chapter: "Chapter Assessment",
  module: "Module Assessment",
  revision: "Spaced Revision"
};

export default function AssessmentModal({
  assessment,
  revisionTopic = null,
  activePlanRecord,
  queuedAssessments = [],
  intervalPolicy,
  useDemoMode = false,
  onAssessmentUpdated,
  onAssessmentCompleted,
  onRevisionCompleted,
  onAdvanceQueue,
  onPauseAndClose
}) {
  const isRevision = Boolean(revisionTopic && !assessment);

  const [loadingGen, setLoadingGen] = useState(false);
  const [genError, setGenError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [actionError, setActionError] = useState("");
  const [selectedOption, setSelectedOption] = useState(null);
  const [showHint, setShowHint] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [completionResult, setCompletionResult] = useState(null);
  const [isClosing, setIsClosing] = useState(false);

  const [revSessionId, setRevSessionId] = useState(null);
  const [revQuestions, setRevQuestions] = useState([]);
  const [revAnswers, setRevAnswers] = useState({});
  const [interleave, setInterleave] = useState(false);

  const questions = isRevision ? revQuestions : assessment?.questions || [];
  const submittedAnswers = isRevision ? revAnswers : assessment?.currentAttempt?.answers || {};

  const activeKey = isRevision
    ? `rev::${revisionTopic?.topicId}`
    : assessment?.assessmentId;

  useEffect(() => {
    setCompletionResult(null);
    setActionError("");
    setGenError("");
    setSelectedOption(null);
    setShowHint(false);

    if (isRevision) {
      setRevSessionId(null);
      setRevQuestions([]);
      setRevAnswers({});
      setCurrentIndex(0);
      startRevisionMcq(false);
    } else if (questions.length > 0) {
      const savedIdx = assessment?.currentAttempt?.currentIndex;
      if (typeof savedIdx === "number" && savedIdx >= 0 && savedIdx < questions.length) {
        setCurrentIndex(savedIdx);
      } else {
        const firstUnanswered = questions.findIndex(q => !submittedAnswers[q.id]);
        setCurrentIndex(firstUnanswered >= 0 ? firstUnanswered : 0);
      }
    } else {
      setCurrentIndex(0);
    }
  }, [activeKey]);

  useEffect(() => {
    if (isRevision || !assessment || (assessment.questions || []).length > 0 || !activePlanRecord) return;
    generateAssessmentMcqs();
  }, [assessment?.assessmentId]);

  async function generateAssessmentMcqs() {
    if (!assessment || !activePlanRecord) return;
    setLoadingGen(true);
    setGenError("");
    try {
      const res = await api.generateAssessment(assessment.assessmentId, {
        planId: activePlanRecord.id,
        level: assessment.level,
        unitId: assessment.unitId,
        plan: activePlanRecord.plan,
        constraints: activePlanRecord.constraints
      });
      onAssessmentUpdated(res.assessment);
    } catch (err) {
      setGenError(err.message);
    } finally {
      setLoadingGen(false);
    }
  }

  async function startRevisionMcq(useInterleave) {
    if (!revisionTopic) return;
    setLoadingGen(true);
    setGenError("");
    setCompletionResult(null);
    setRevAnswers({});
    setSelectedOption(null);
    setCurrentIndex(0);
    try {
      await api.createTopic({
        planId: activePlanRecord?.id,
        topicName: revisionTopic.topicName,
        sourceTaskId: revisionTopic.sourceTaskId,
        learnedAt: revisionTopic.learnedAt
      }).catch(() => {});

      const res = await api.generateRecall({
        topicId: revisionTopic.topicId,
        topicName: revisionTopic.topicName,
        studyContext: activePlanRecord?.plan?.title || "",
        interleave: useInterleave,
        useDemo: useDemoMode
      });
      setRevSessionId(res.sessionId);
      setRevQuestions(res.questions || []);
    } catch (err) {
      setGenError(err.message);
    } finally {
      setLoadingGen(false);
    }
  }

  if (!assessment && !revisionTopic) return null;

  const currentQuestion = questions[currentIndex] || null;
  const currentEval = currentQuestion ? submittedAnswers[currentQuestion.id] : null;
  const allAnswered = questions.length > 0 && questions.every(q => Boolean(submittedAnswers[q.id]));

  async function handleSubmitAnswer() {
    if (!currentQuestion || !selectedOption || currentEval) return;
    setSubmitting(true);
    setActionError("");
    try {
      if (isRevision) {
        const evalRes = await api.checkMcqAnswer({
          sessionId: revSessionId,
          questionId: currentQuestion.id,
          selectedOptionId: selectedOption
        });
        setRevAnswers(prev => ({ ...prev, [currentQuestion.id]: evalRes }));
      } else {
        const res = await api.submitAssessmentAnswer(assessment.assessmentId, {
          questionId: currentQuestion.id,
          selectedOptionId: selectedOption
        });
        onAssessmentUpdated(res.assessment);
      }
    } catch (err) {
      setActionError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleNextOrComplete() {
    if (currentIndex + 1 < questions.length) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setSelectedOption(null);
      setShowHint(false);
      if (!isRevision && assessment) {
        api.updateAssessmentPosition(assessment.assessmentId, nextIdx)
          .then(res => res?.assessment && onAssessmentUpdated(res.assessment))
          .catch(() => {});
      }
      return;
    }

    if (!allAnswered) {
      const missingIdx = questions.findIndex(q => !submittedAnswers[q.id]);
      if (missingIdx >= 0) setCurrentIndex(missingIdx);
      return;
    }

    setCompleting(true);
    setActionError("");
    try {
      if (isRevision) {
        const total = questions.length;
        const correct = questions.filter(q => revAnswers[q.id]?.isCorrect).length;
        const incorrect = total - correct;
        const res = await api.submitReview({
          planId: activePlanRecord?.id,
          topicId: revisionTopic.topicId,
          method: interleave ? "interleaving" : "active_recall",
          questionsAttempted: total,
          correctAnswers: correct,
          partialAnswers: 0,
          incorrectAnswers: incorrect,
          policyIntervals: intervalPolicy
        });
        setCompletionResult({
          attempt: {
            totalQuestions: total,
            correctAnswers: correct,
            incorrectAnswers: incorrect,
            scorePercent: Math.round((correct / total) * 100)
          },
          nextIntervalDays: res.topic.reviewIntervalDays,
          nextReviewDate: String(res.topic.nextReviewAt).slice(0, 10)
        });
        onRevisionCompleted?.(res);
      } else {
        const res = await api.completeAssessment(assessment.assessmentId, {
          planId: activePlanRecord?.id,
          policyIntervals: intervalPolicy
        });
        setCompletionResult(res);
        onAssessmentCompleted(res);
      }
    } catch (err) {
      setActionError(err.message);
    } finally {
      setCompleting(false);
    }
  }

  async function handlePause() {
    if (!isRevision && assessment && !completionResult && questions.length > 0) {
      try {
        const res = await api.updateAssessmentPosition(assessment.assessmentId, currentIndex);
        if (res?.assessment) onAssessmentUpdated(res.assessment);
      } catch {
        // Still allow closing modal
      }
    }
    setIsClosing(true);
    setTimeout(() => {
      setIsClosing(false);
      onPauseAndClose();
    }, 130);
  }

  async function handleRetake() {
    setActionError("");
    if (isRevision) {
      await startRevisionMcq(interleave);
      return;
    }
    try {
      const res = await api.retakeAssessment(assessment.assessmentId);
      setCompletionResult(null);
      setCurrentIndex(0);
      setSelectedOption(null);
      setShowHint(false);
      onAssessmentUpdated(res.assessment);
    } catch (err) {
      setActionError(err.message);
    }
  }

  const headerLevel = isRevision ? "revision" : assessment.level;
  const headerTitle = isRevision ? revisionTopic.topicName : assessment.unitTitle;

  return (
    <div
      className={`modal-backdrop ${isClosing ? "closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={LEVEL_LABELS[headerLevel]}
    >
      <div className={`modal-card surface ${isClosing ? "closing" : ""}`}>
        <div className="section-head">
          <div>
            <div className="muted small">{LEVEL_LABELS[headerLevel]}</div>
            <h2>{headerTitle}</h2>
          </div>
          <div className="header-actions">
            {isRevision && (
              <label className="inline-check">
                <input
                  type="checkbox"
                  checked={interleave}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setInterleave(next);
                    startRevisionMcq(next);
                  }}
                />
                <span>Interleave</span>
              </label>
            )}
            {!isRevision && queuedAssessments.length > 0 && (
              <span className="pill">Next: {LEVEL_LABELS[queuedAssessments[0].level]}</span>
            )}
            <button type="button" className="btn-ghost" onClick={handlePause}>
              {completionResult || isRevision ? "Close" : "Pause & Resume Later"}
            </button>
          </div>
        </div>

        {loadingGen && (
          <div className="skeleton-stack" aria-busy="true" aria-label="Loading questions">
            <div className="skeleton-line" style={{ width: "45%" }} />
            <div className="skeleton-line" style={{ width: "90%", height: 18 }} />
            <div className="skeleton-box" />
            <div className="skeleton-box" />
            <div className="skeleton-box" />
            <div className="skeleton-box" />
          </div>
        )}

        {genError && !loadingGen && (
          <div className="notice error">
            <div><strong>Could not load assessment:</strong> {genError}</div>
            <div className="mcq-actions">
              <button type="button" className="btn-secondary" onClick={onPauseAndClose}>
                Close
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => (isRevision ? startRevisionMcq(interleave) : generateAssessmentMcqs())}
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {actionError && <div className="notice error">{actionError}</div>}

        {!loadingGen && !genError && !completionResult && currentQuestion && (
          <div className="mcq-card">
            <div className="mcq-meta-bar">
              <span className="muted small">
                Question {currentIndex + 1} of {questions.length} · {currentQuestion.topicName}
              </span>
              <span className="pill">{currentQuestion.difficulty}</span>
            </div>

            <div className="progress-track">
              <div
                className="progress-fill"
                style={{ width: `${Math.round(((currentIndex + 1) / questions.length) * 100)}%` }}
              />
            </div>

            <p className="recall-q">{currentQuestion.question}</p>

            {currentQuestion.hint && (
              <div>
                <button type="button" className="btn-xs" onClick={() => setShowHint(h => !h)}>
                  {showHint ? "Hide Hint" : "Show Hint"}
                </button>
                {showHint && <p className="muted small mt-sm">{currentQuestion.hint}</p>}
              </div>
            )}

            <div className="mcq-options">
              {currentQuestion.options.map(opt => {
                const isSubmitted = Boolean(currentEval);
                const isSelected = isSubmitted
                  ? currentEval.selectedOptionId === opt.id
                  : selectedOption === opt.id;
                const isCorrectOpt = isSubmitted && currentEval.correctOptionId === opt.id;
                const isWrongSelected = isSubmitted && isSelected && !currentEval.isCorrect;

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isSubmitted}
                    onClick={() => setSelectedOption(opt.id)}
                    className={`mcq-option ${isSelected ? "selected" : ""} ${
                      isCorrectOpt ? "correct" : ""
                    } ${isWrongSelected ? "incorrect" : ""}`}
                  >
                    <span className="opt-letter">{opt.id}</span>
                    <span>{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {!currentEval ? (
              <div className="mcq-actions">
                <button
                  type="button"
                  className="btn-primary"
                  disabled={!selectedOption || submitting}
                  onClick={handleSubmitAnswer}
                >
                  {submitting ? "Checking..." : "Submit Answer"}
                </button>
              </div>
            ) : (
              <div className={`notice ${currentEval.isCorrect ? "success" : "error"}`}>
                <strong>
                  {currentEval.isCorrect
                    ? "Correct"
                    : `Incorrect — Correct option: ${currentEval.correctOptionId}`}
                </strong>
                <div>{currentEval.explanation}</div>
                <div className="mcq-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={completing}
                    onClick={handleNextOrComplete}
                  >
                    {currentIndex + 1 < questions.length
                      ? "Next Question"
                      : completing
                      ? "Saving..."
                      : "View Results"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {completionResult && (
          <div className="results-card">
            <h3>
              {headerTitle} — {completionResult.attempt.scorePercent}%
            </h3>
            <div className="metric-strip">
              <div><span>Total</span><strong>{completionResult.attempt.totalQuestions}</strong></div>
              <div><span>Correct</span><strong>{completionResult.attempt.correctAnswers}</strong></div>
              <div><span>Incorrect</span><strong>{completionResult.attempt.incorrectAnswers}</strong></div>
            </div>

            {!isRevision && completionResult.topicBreakdown?.length > 0 && (
              <div>
                <h4>Topic-Wise Performance</h4>
                <ul className="compact-list">
                  {completionResult.topicBreakdown.map((tb, idx) => (
                    <li key={idx}>
                      <strong>{tb.topicName}</strong>: {tb.correct}/{tb.total} ({tb.accuracyPercent}%)
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {isRevision && (
              <div className="notice success">
                Next revision scheduled in {completionResult.nextIntervalDays} day(s) ({completionResult.nextReviewDate}).
              </div>
            )}

            {!isRevision && completionResult.weakTopics?.length > 0 && (
              <div className="notice warning">
                <strong>Recommended Revision:</strong>{" "}
                {completionResult.weakTopics.map(w => `${w.topicName} (${w.accuracyPercent}%)`).join(", ")}
              </div>
            )}

            <div className="mcq-actions">
              <button type="button" className="btn-secondary" onClick={handleRetake}>
                Retake
              </button>
              <button type="button" className="btn-primary" onClick={onAdvanceQueue}>
                {!isRevision && queuedAssessments.length > 0
                  ? `Next: ${LEVEL_LABELS[queuedAssessments[0].level]}`
                  : "Done"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
