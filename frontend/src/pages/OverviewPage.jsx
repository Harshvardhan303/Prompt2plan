import { Link } from "react-router-dom";

function KnowledgeNetworkVisual() {
  return (
    <svg
      width="240"
      height="180"
      viewBox="0 0 240 180"
      fill="none"
      aria-hidden="true"
      style={{ maxWidth: "100%", height: "auto" }}
    >
      <defs>
        <linearGradient id="nodeSteel" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#4F68A1" />
          <stop offset="100%" stopColor="#283A52" />
        </linearGradient>
        <linearGradient id="nodeSilver" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#C3C5CB" />
          <stop offset="100%" stopColor="#555C69" />
        </linearGradient>
      </defs>
      {/* Precision geometric pathways */}
      <path d="M40 130 L105 55 L185 45 L205 115 L125 145 Z" stroke="#34495E" strokeWidth="1.25" />
      <path d="M40 130 L125 145 M105 55 L125 145 M105 55 L205 115" stroke="#4F68A1" strokeWidth="1.25" strokeOpacity="0.65" />
      <path d="M72 88 L155 95 L185 45" stroke="#C3C5CB" strokeWidth="1" strokeOpacity="0.4" strokeDasharray="3 3" />

      {/* Outer rings */}
      <circle cx="105" cy="55" r="22" stroke="#34495E" strokeWidth="1" />
      <circle cx="155" cy="95" r="30" stroke="#34495E" strokeWidth="1" strokeDasharray="4 4" />

      {/* Metallic learning nodes */}
      <circle cx="40" cy="130" r="8" fill="url(#nodeSilver)" />
      <circle cx="105" cy="55" r="12" fill="url(#nodeSteel)" stroke="#C3C5CB" strokeWidth="1" />
      <circle cx="185" cy="45" r="9" fill="url(#nodeSilver)" />
      <circle cx="205" cy="115" r="7" fill="url(#nodeSteel)" />
      <circle cx="125" cy="145" r="10" fill="url(#nodeSteel)" stroke="#B87A4B" strokeWidth="1.25" />
      <circle cx="155" cy="95" r="6" fill="#B87A4B" />
      <circle cx="72" cy="88" r="5" fill="#C3C5CB" />
    </svg>
  );
}

export default function OverviewPage({
  activePlanRecord,
  currentDayIndex,
  memoryStats,
  assessments = [],
  assessmentAttempts = [],
  onNewGoal,
  onSetCurrentDayIndex,
  onToggleTaskStatus
}) {
  if (!activePlanRecord) {
    return (
      <div className="page-stack">
        <section className="hero-editorial">
          <div>
            <h1 className="hero-title">Turn your goals into structured progress.</h1>
            <p className="hero-sub">
              Build intelligent learning roadmaps, practise what you learn and continuously improve your progress.
            </p>
            <button type="button" className="btn-primary" onClick={onNewGoal}>
              Create Your First Goal
            </button>
          </div>
          <div className="hero-visual">
            <KnowledgeNetworkVisual />
          </div>
        </section>
      </div>
    );
  }

  const { plan, constraints, feasibility } = activePlanRecord;
  const milestones = plan.milestones || [];
  const allTasks = milestones.flatMap(m => m.tasks || []);
  const completedCount = allTasks.filter(t => t.status === "completed").length;
  const percent = allTasks.length ? Math.round((completedCount / allTasks.length) * 100) : 0;

  const todaysTasks = allTasks.filter(t => t.dayIndex === currentDayIndex);
  const nextChapter = milestones.find(m =>
    (m.tasks || []).some(t => t.status !== "completed")
  );
  const pendingAssessmentsCount = assessments.filter(a => a.status !== "completed").length;

  const recentActivity = [
    ...assessmentAttempts.map(a => ({
      id: a.attemptId,
      date: String(a.completedAt).slice(0, 10),
      label: `${a.unitTitle} (${a.level})`,
      score: `${a.scorePercent}%`
    })),
    ...memoryStats.recentHistory.map(r => ({
      id: r.attemptId,
      date: String(r.revisionDate).slice(0, 10),
      label: `Revision: ${r.topicName}`,
      score: `${Math.round(r.recallScore * 100)}%`
    }))
  ].slice(0, 5);

  return (
    <div className="page-stack">
      <section className="hero-editorial">
        <div>
          <div className="muted small" style={{ marginBottom: 6 }}>
            Active Goal · Day {currentDayIndex} of {constraints.deadlineDays}
          </div>
          <h1 className="hero-title">{plan.title}</h1>
          <p className="hero-sub">{plan.summary}</p>
          <div className="header-actions">
            <Link to="/plans" className="btn-primary">Open Curriculum</Link>
            <Link to="/memory" className="btn-secondary">Memory &amp; Retention</Link>
          </div>
        </div>
        <div className="hero-visual">
          <KnowledgeNetworkVisual />
        </div>
      </section>

      {feasibility && !feasibility.feasible && (
        <div className="notice warning">
          <strong>Capacity Notice:</strong> {feasibility.reason}
        </div>
      )}

      <section className="stat-strip">
        <div className="stat-cell">
          <span>Overall Completion</span>
          <strong>{percent}%</strong>
          <small>{completedCount} of {allTasks.length} tasks</small>
        </div>
        <div className="stat-cell">
          <span>Next Milestone</span>
          <strong className="kpi-text">{nextChapter ? nextChapter.name : "All complete"}</strong>
          <small>{milestones.length} chapters</small>
        </div>
        <div className="stat-cell">
          <span>Pending Assessments</span>
          <strong>{pendingAssessmentsCount}</strong>
          <small><Link to="/memory" className="inline-link">View assessments</Link></small>
        </div>
        <div className="stat-cell">
          <span>Upcoming Revisions</span>
          <strong>{memoryStats.dueTodayCount + memoryStats.upcomingCount}</strong>
          <small>{memoryStats.dueTodayCount} due today</small>
        </div>
      </section>

      <div className="two-col-grid">
        <section className="surface">
          <div className="section-head">
            <h2>Learning Activities (Day {currentDayIndex})</h2>
            <div className="header-actions">
              {onSetCurrentDayIndex && (
                <>
                  <button
                    type="button"
                    className="btn-xs"
                    disabled={currentDayIndex <= 1}
                    onClick={() => onSetCurrentDayIndex(Math.max(1, currentDayIndex - 1))}
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    className="btn-xs"
                    disabled={currentDayIndex >= constraints.deadlineDays}
                    onClick={() =>
                      onSetCurrentDayIndex(Math.min(constraints.deadlineDays, currentDayIndex + 1))
                    }
                  >
                    Next
                  </button>
                </>
              )}
              <Link to="/plans" className="inline-link">View curriculum</Link>
            </div>
          </div>
          {todaysTasks.length === 0 ? (
            <p className="muted small">No tasks scheduled for Day {currentDayIndex}. Open My Plans to continue.</p>
          ) : (
            <div className="list-stack">
              {todaysTasks.map(task => (
                <div key={task.id} className={`list-row ${task.status}`}>
                  <div>
                    <div className="row-title">{task.title}</div>
                    <div className="muted small">
                      {task.category} · {task.durationMinutes} min
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn-xs ${task.status === "completed" ? "active-green" : ""}`}
                    onClick={() =>
                      onToggleTaskStatus(task.id, task.status === "completed" ? "pending" : "completed")
                    }
                  >
                    {task.status === "completed" ? "Completed" : "Complete"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface">
          <div className="section-head">
            <h2>Revisions &amp; Recent Activity</h2>
            <Link to="/memory" className="inline-link">Open retention</Link>
          </div>
          {memoryStats.dueToday.length === 0 && recentActivity.length === 0 ? (
            <p className="muted small">
              Complete a learning task in Overview or My Plans to track topics and schedule revisions.
            </p>
          ) : (
            <div className="page-stack">
              {memoryStats.dueToday.length > 0 && (
                <div>
                  <h4>Due for Revision</h4>
                  <ul className="compact-list">
                    {memoryStats.dueToday.slice(0, 4).map(t => (
                      <li key={t.topicId}>
                        <strong>{t.topicName}</strong> · {t.reviewIntervalDays}d interval
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {recentActivity.length > 0 && (
                <div>
                  <h4>Recent Activity</h4>
                  <ul className="compact-list">
                    {recentActivity.map(act => (
                      <li key={act.id}>
                        {act.date} · <strong>{act.label}</strong> — {act.score}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
