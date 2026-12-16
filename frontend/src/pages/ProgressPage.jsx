import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid
} from "recharts";

export default function ProgressPage({ activePlanRecord, memoryStats, assessments = [] }) {
  if (!activePlanRecord) {
    return (
      <div className="empty-box surface">
        <h2>No Progress Data Yet</h2>
        <p className="muted">Create a plan and complete tasks or quizzes to view progress.</p>
      </div>
    );
  }

  const milestones = activePlanRecord.plan.milestones || [];
  const allTasks = milestones.flatMap(m => m.tasks || []);
  const completedTasks = allTasks.filter(t => t.status === "completed");
  const completionRate = allTasks.length ? Math.round((completedTasks.length / allTasks.length) * 100) : 0;

  const completedChapters = milestones.filter(m => {
    const req = (m.tasks || []).filter(t => t.category !== "revision");
    return req.length > 0 && req.every(t => t.status === "completed");
  }).length;

  const moduleMap = new Map();
  for (const m of milestones) {
    const key = m.module || m.name;
    if (!moduleMap.has(key)) moduleMap.set(key, []);
    moduleMap.get(key).push(m);
  }
  const completedModules = Array.from(moduleMap.values()).filter(chs =>
    chs.every(ch => {
      const req = (ch.tasks || []).filter(t => t.category !== "revision");
      return req.length > 0 && req.every(t => t.status === "completed");
    })
  ).length;

  const chapterProgressData = milestones.map((m, idx) => {
    const total = (m.tasks || []).length;
    const done = (m.tasks || []).filter(t => t.status === "completed").length;
    return {
      name: `Ch ${idx + 1}`,
      completedPercent: total > 0 ? Math.round((done / total) * 100) : 0
    };
  });

  const topicQuizData = memoryStats.topicPerformance
    .filter(t => t.averageQuizAccuracyPercent !== null)
    .map(t => ({
      name: t.topicName.slice(0, 18),
      accuracy: t.averageQuizAccuracyPercent
    }));

  const completedAssessmentsCount = assessments.filter(a => a.status === "completed").length;

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Progress</h1>
          <p className="muted">Learning completion and recorded assessment performance.</p>
        </div>
      </header>

      <section className="stat-strip">
        <div className="stat-cell">
          <span>Task Completion</span>
          <strong>{completionRate}%</strong>
          <small>{completedTasks.length} of {allTasks.length} tasks</small>
        </div>
        <div className="stat-cell">
          <span>Chapter Completion</span>
          <strong>{completedChapters}/{milestones.length}</strong>
          <small>Modules: {completedModules}/{moduleMap.size}</small>
        </div>
        <div className="stat-cell">
          <span>Assessments &amp; Revisions</span>
          <strong>{completedAssessmentsCount + memoryStats.completedRevisionSessions}</strong>
          <small>{memoryStats.completedRevisionSessions} revision session(s)</small>
        </div>
        <div className="stat-cell">
          <span>Quiz Accuracy</span>
          <strong>{memoryStats.quizAccuracyPercent !== null ? `${memoryStats.quizAccuracyPercent}%` : "—"}</strong>
          <small>{memoryStats.weakTopicsCount} weak topic(s)</small>
        </div>
      </section>

      <div className="two-col-grid">
        <section className="surface">
          <h2>Chapter Completion (%)</h2>
          {completedTasks.length === 0 ? (
            <div className="empty-chart">
              <p className="muted small">
                No completed tasks yet. Complete a task in Overview or My Plans to track chapter progress.
              </p>
            </div>
          ) : (
            <div style={{ width: "100%", height: 250 }}>
              <ResponsiveContainer>
                <BarChart data={chapterProgressData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="name" stroke="#AAB4BF" />
                  <YAxis domain={[0, 100]} stroke="#AAB4BF" />
                  <Tooltip />
                  <Bar dataKey="completedPercent" fill="#4F68A1" name="Completed %" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="surface">
          <h2>Topic Quiz Accuracy (%)</h2>
          {topicQuizData.length === 0 ? (
            <div className="empty-chart">
              <p className="muted small">
                No quiz attempts recorded yet. Complete an assessment or revision quiz to view accuracy.
              </p>
            </div>
          ) : (
            <div style={{ width: "100%", height: 250 }}>
              <ResponsiveContainer>
                <BarChart data={topicQuizData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="name" stroke="#AAB4BF" />
                  <YAxis domain={[0, 100]} stroke="#AAB4BF" />
                  <Tooltip />
                  <Bar dataKey="accuracy" fill="#C3C5CB" name="Accuracy %" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      <section className="surface">
        <h2>Weak Topics Needing Revision</h2>
        {memoryStats.weakTopics.length === 0 ? (
          <p className="muted small">No weak topics identified from recorded quizzes.</p>
        ) : (
          <ul className="compact-list">
            {memoryStats.weakTopics.map(t => (
              <li key={t.topicId}>
                <strong>{t.topicName}</strong> — Last score:{" "}
                {t.lastRecallScore !== null ? `${Math.round(t.lastRecallScore * 100)}%` : "N/A"} · Next review:{" "}
                {String(t.nextReviewAt).slice(0, 10)}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
