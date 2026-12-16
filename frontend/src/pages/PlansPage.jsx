import { useEffect, useState } from "react";
import { exportPlanToPdf } from "../utils/exportPlanPdf";

function slugifyUnit(value) {
  return String(value || "unit")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "unit";
}

function calculateMetrics(plan, constraints) {
  if (plan?.metrics) return plan.metrics;
  const milestones = plan?.milestones || [];
  const allTasks = milestones.flatMap(m => m.tasks || []);
  const phases = new Set(milestones.map(m => m.phase || "Phase 1").filter(Boolean));
  const modules = new Set(milestones.map(m => m.module || m.name).filter(Boolean));
  const topicSet = new Set();
  const subtopicSet = new Set();
  let totalExercises = 0;

  for (const m of milestones) {
    for (const t of m.topics || []) topicSet.add(t);
    for (const o of m.topicOutlines || []) {
      if (o.topic) topicSet.add(o.topic);
      for (const s of o.subtopics || []) subtopicSet.add(s);
    }
    totalExercises += (m.exercises || []).length;
    for (const t of m.tasks || []) {
      for (const tp of t.topics || []) topicSet.add(tp);
      for (const st of t.subtopics || []) subtopicSet.add(st);
    }
  }

  const totalEstimatedMinutes = allTasks.reduce((s, t) => s + Number(t.durationMinutes || 0), 0);
  const deadlineDays = Number(constraints?.deadlineDays || plan?.durationDays || 14);
  const daysPerWeek = Number(constraints?.availableDaysPerWeek || 7);
  const dailyMinutes = Number(
    plan?.dailyMinutes || Math.round(Number(constraints?.hoursPerDay || 2) * 60)
  );
  const availableDays = Math.max(1, Math.round((deadlineDays * daysPerWeek) / 7));
  const availableCapacityMinutes = availableDays * dailyMinutes;

  return {
    totalPhases: Math.max(phases.size, (plan?.learningPhases || []).length),
    totalModules: modules.size,
    totalChapters: milestones.length,
    totalTopics: topicSet.size,
    totalSubtopics: subtopicSet.size,
    totalExercises,
    totalTasks: allTasks.length,
    totalEstimatedHours: Number((totalEstimatedMinutes / 60).toFixed(1)),
    availableCapacityHours: Number((availableCapacityMinutes / 60).toFixed(1)),
    deadlineDays
  };
}

function groupByPhaseAndModule(milestones = []) {
  const phases = new Map();
  for (const ch of milestones) {
    const phaseName = ch.phase || "Phase 1";
    const moduleName = ch.module || ch.name || "Module 1";
    if (!phases.has(phaseName)) phases.set(phaseName, new Map());
    const modMap = phases.get(phaseName);
    if (!modMap.has(moduleName)) modMap.set(moduleName, []);
    modMap.get(moduleName).push(ch);
  }
  return Array.from(phases.entries()).map(([phaseName, modMap]) => ({
    phaseName,
    modules: Array.from(modMap.entries()).map(([moduleName, chapters]) => ({
      moduleName,
      moduleId: `mod-${slugifyUnit(moduleName)}`,
      chapters
    }))
  }));
}

export default function PlansPage({
  plans,
  activePlanId,
  assessments = [],
  onSelectPlan,
  onToggleTaskStatus,
  onOpenAssessment,
  onReplan,
  replanning,
  replanNotice
}) {
  const active = plans.find(p => p.id === activePlanId) || plans[0] || null;
  const milestones = active?.plan?.milestones || [];
  const [selectedChapterId, setSelectedChapterId] = useState(milestones[0]?.id || null);
  const [showVersions, setShowVersions] = useState(false);

  useEffect(() => {
    const firstId = active?.plan?.milestones?.[0]?.id || null;
    setSelectedChapterId(firstId);
  }, [active?.id]);

  if (!plans.length) {
    return (
      <div className="empty-box surface">
        <h2>No Plans Yet</h2>
        <p className="muted">Create a goal to generate your first structured learning roadmap.</p>
      </div>
    );
  }

  const assessmentByKey = new Map(
    assessments.map(a => [`${a.level}::${a.unitId}`, a])
  );

  const metrics = active ? calculateMetrics(active.plan, active.constraints) : null;
  const phaseTree = active ? groupByPhaseAndModule(milestones) : [];
  const planSummary = active?.plan?.planSummary;
  const uniqueVersions = active
    ? Array.from(new Map((active.plan.versions || []).map(v => [v.version, v])).values())
    : [];

  const selectedChapter =
    milestones.find(m => m.id === selectedChapterId) || milestones[0] || null;

  const selectedChapterAssessment = selectedChapter
    ? assessmentByKey.get(`chapter::${selectedChapter.id}`)
    : null;
  const selectedDone = selectedChapter
    ? (selectedChapter.tasks || []).filter(t => t.status === "completed").length
    : 0;
  const selectedTotal = selectedChapter ? (selectedChapter.tasks || []).length : 0;
  const selectedPercent = selectedTotal > 0 ? Math.round((selectedDone / selectedTotal) * 100) : 0;

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>{active?.plan?.title || "My Plans"}</h1>
          {active?.plan?.summary && <p className="muted">{active.plan.summary}</p>}
        </div>
        {active && (
          <div className="header-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => exportPlanToPdf(active, metrics)}
            >
              Download PDF
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setShowVersions(v => !v)}
            >
              Version {active.plan.version || 1} ({uniqueVersions.length || 1})
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => onReplan(active)}
              disabled={replanning}
            >
              {replanning ? "Replanning..." : "Adaptive Replan"}
            </button>
          </div>
        )}
      </header>

      {replanNotice && <div className="notice info">{replanNotice}</div>}

      {plans.length > 1 && (
        <div className="plan-tabs">
          {plans.map(rec => (
            <button
              key={rec.id}
              type="button"
              className={`plan-tab ${rec.id === active?.id ? "active" : ""}`}
              onClick={() => onSelectPlan(rec.id)}
            >
              <strong>{rec.plan.title}</strong>
              <span className="muted small">v{rec.plan.version || 1}</span>
            </button>
          ))}
        </div>
      )}

      {active && metrics && (
        <>
          {showVersions && (
            <section className="surface">
              <h3>Version History</h3>
              <ul className="compact-list">
                {uniqueVersions.map(v => (
                  <li key={v.version}>
                    <strong>v{v.version}</strong> ({new Date(v.createdAt).toLocaleString()}): {v.changeSummary}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div className="metric-inline">
            <div><span>Phases</span><strong>{metrics.totalPhases}</strong></div>
            <div><span>Modules</span><strong>{metrics.totalModules}</strong></div>
            <div><span>Chapters</span><strong>{metrics.totalChapters}</strong></div>
            <div><span>Topics</span><strong>{metrics.totalTopics}</strong></div>
            <div><span>Subtopics</span><strong>{metrics.totalSubtopics}</strong></div>
            <div><span>Exercises</span><strong>{metrics.totalExercises}</strong></div>
            <div><span>Planned / Capacity</span><strong>{metrics.totalEstimatedHours}h / {metrics.availableCapacityHours}h</strong></div>
            <div><span>Deadline</span><strong>{metrics.deadlineDays} days</strong></div>
          </div>

          <details className="surface">
            <summary className="accordion-summary">
              <strong>Roadmap Summary &amp; Constraints</strong>
              <span className="muted small">
                {active.constraints.deadlineDays}d · {active.constraints.hoursPerDay}h/day · {active.constraints.level}
              </span>
            </summary>

            {planSummary && (planSummary.whatYouWillLearn || planSummary.whatYouWillPractise || planSummary.whatYouWillBeAbleToDo) && (
              <div className="summary-cols mt">
                {planSummary.whatYouWillLearn && (
                  <div>
                    <h4>What You Will Learn</h4>
                    <p className="muted small">{planSummary.whatYouWillLearn}</p>
                  </div>
                )}
                {planSummary.whatYouWillPractise && (
                  <div>
                    <h4>What You Will Practise</h4>
                    <p className="muted small">{planSummary.whatYouWillPractise}</p>
                  </div>
                )}
                {planSummary.whatYouWillBeAbleToDo && (
                  <div>
                    <h4>What You Will Be Able To Do</h4>
                    <p className="muted small">{planSummary.whatYouWillBeAbleToDo}</p>
                  </div>
                )}
              </div>
            )}

            <div className="metric-inline mt">
              <div><span>Days / Week</span><strong>{active.constraints.availableDaysPerWeek}</strong></div>
              <div><span>Unavailable Days</span><strong>{active.constraints.unavailableDays?.join(", ") || "None"}</strong></div>
              <div><span>Existing Knowledge</span><strong>{active.constraints.existingKnowledge || "None"}</strong></div>
              <div><span>Breaks</span><strong>{active.constraints.breakPreferences || "Default"}</strong></div>
            </div>
          </details>

          <div className="curriculum-split">
            <aside className="curriculum-sidebar" aria-label="Curriculum Navigation">
              {phaseTree.map((phaseGroup, pIdx) => (
                <details key={phaseGroup.phaseName} className="tree-phase" open={pIdx === 0 || phaseGroup.modules.some(m => m.chapters.some(c => c.id === selectedChapter?.id))}>
                  <summary className="tree-phase-title">{phaseGroup.phaseName}</summary>
                  {phaseGroup.modules.map(mod => {
                    const moduleAssessment = assessmentByKey.get(`module::${mod.moduleId}`);
                    return (
                      <div key={mod.moduleId} className="tree-module">
                        <div className="tree-module-head">
                          <span>{mod.moduleName}</span>
                          {moduleAssessment && (
                            <button
                              type="button"
                              className="btn-xs"
                              onClick={() => onOpenAssessment(moduleAssessment)}
                            >
                              {moduleAssessment.status === "completed"
                                ? `${moduleAssessment.lastScorePercent}%`
                                : "Quiz"}
                            </button>
                          )}
                        </div>
                        {mod.chapters.map(ch => {
                          const done = (ch.tasks || []).filter(t => t.status === "completed").length;
                          const total = (ch.tasks || []).length;
                          const isSelected = selectedChapter?.id === ch.id;
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              className={`tree-chapter-btn ${isSelected ? "active" : ""}`}
                              onClick={() => setSelectedChapterId(ch.id)}
                            >
                              <span>{ch.name}</span>
                              <span className="muted small">{done}/{total}</span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })}
                </details>
              ))}
            </aside>

            <section className="curriculum-detail">
              {!selectedChapter ? (
                <p className="muted">Select a chapter from the curriculum tree.</p>
              ) : (
                <>
                  <div className="section-block" style={{ paddingTop: 0 }}>
                    <div className="section-head">
                      <div>
                        <div className="muted small">
                          {selectedChapter.phase || "Phase 1"} · {selectedChapter.module}
                        </div>
                        <h2>{selectedChapter.name}</h2>
                      </div>
                      {selectedChapterAssessment && (
                        <button
                          type="button"
                          className="btn-secondary small"
                          onClick={() => onOpenAssessment(selectedChapterAssessment)}
                        >
                          {selectedChapterAssessment.status === "completed"
                            ? `Chapter Results: ${selectedChapterAssessment.lastScorePercent}%`
                            : selectedChapterAssessment.status === "in_progress"
                            ? "Resume Chapter Assessment"
                            : "Start Chapter Assessment"}
                        </button>
                      )}
                    </div>
                    {selectedChapter.description && (
                      <p className="muted">{selectedChapter.description}</p>
                    )}
                    <div className="progress-track mt-sm">
                      <div className="progress-fill" style={{ width: `${selectedPercent}%` }} />
                    </div>
                    <div className="muted small mt-sm">
                      Chapter progress: {selectedDone} of {selectedTotal} tasks completed ({selectedPercent}%)
                    </div>
                  </div>

                  {(selectedChapter.learningObjectives?.length > 0 || selectedChapter.prerequisites?.length > 0) && (
                    <div className="section-block chapter-meta-grid">
                      {selectedChapter.learningObjectives?.length > 0 && (
                        <div>
                          <h4>Learning Objectives</h4>
                          <ul className="compact-list">
                            {selectedChapter.learningObjectives.map((obj, i) => <li key={i}>{obj}</li>)}
                          </ul>
                        </div>
                      )}
                      {selectedChapter.prerequisites?.length > 0 && (
                        <div>
                          <h4>Prerequisites</h4>
                          <ul className="compact-list">
                            {selectedChapter.prerequisites.map((pr, i) => <li key={i}>{pr}</li>)}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {selectedChapter.topicOutlines?.length > 0 && (
                    <div className="section-block">
                      <h3>Topics &amp; Subtopics</h3>
                      <div className="topic-list-block mt-sm">
                        {selectedChapter.topicOutlines.map((item, i) => (
                          <div key={i} className="topic-entry">
                            <strong>{item.topic}</strong>
                            {item.subtopics?.length > 0 && (
                              <ul className="compact-list">
                                {item.subtopics.map((sub, j) => <li key={j}>{sub}</li>)}
                              </ul>
                            )}
                            {item.concepts?.length > 0 && (
                              <div className="muted small mt-sm">
                                Key concepts: {item.concepts.join(", ")}
                              </div>
                            )}
                            {item.example && (
                              <div className="example-note">
                                <strong>Example:</strong> {item.example}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedChapter.exercises?.length > 0 && (
                    <div className="section-block">
                      <h3>Practical Exercises</h3>
                      <ul className="compact-list">
                        {selectedChapter.exercises.map((ex, i) => <li key={i}>{ex}</li>)}
                      </ul>
                      {selectedChapter.expectedOutcome && (
                        <p className="muted small mt-sm">
                          <strong>Expected Outcome:</strong> {selectedChapter.expectedOutcome}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="section-block">
                    <h3>Learning Tasks</h3>
                    <div className="list-stack">
                      {(selectedChapter.tasks || []).map(t => {
                        const taskAssessment = assessmentByKey.get(`task::${t.id}`);
                        return (
                          <div key={t.id} className={`list-row ${t.status}`}>
                            <div>
                              <div className="row-title">
                                Day {t.dayIndex} · {t.title}
                              </div>
                              <div className="muted small">
                                {t.category} · {t.durationMinutes} min · {t.difficulty}
                              </div>
                              {t.practiceActivity && (
                                <div className="muted small">Practice: {t.practiceActivity}</div>
                              )}
                            </div>
                            <div className="header-actions">
                              {taskAssessment && (
                                <button
                                  type="button"
                                  className="btn-xs"
                                  onClick={() => onOpenAssessment(taskAssessment)}
                                >
                                  {taskAssessment.status === "completed"
                                    ? `Score ${taskAssessment.lastScorePercent}%`
                                    : taskAssessment.status === "in_progress"
                                    ? "Resume Assessment"
                                    : "Start Assessment"}
                                </button>
                              )}
                              {onToggleTaskStatus && (
                                <button
                                  type="button"
                                  className={`btn-xs ${t.status === "completed" ? "active-green" : ""}`}
                                  onClick={() =>
                                    onToggleTaskStatus(t.id, t.status === "completed" ? "pending" : "completed")
                                  }
                                >
                                  {t.status === "completed" ? "Completed" : "Complete"}
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
