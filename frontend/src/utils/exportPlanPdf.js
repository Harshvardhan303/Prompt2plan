function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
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
      chapters
    }))
  }));
}

export function exportPlanToPdf(planRecord, metrics) {
  if (!planRecord?.plan) return;
  const { plan, constraints = {} } = planRecord;
  const phaseTree = groupByPhaseAndModule(plan.milestones || []);
  const summary = plan.planSummary || {};

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(plan.title)} — Learning Plan</title>
  <style>
    @page { margin: 16mm; size: A4; }
    * { box-sizing: border-box; }
    body {
      font-family: Inter, "Segoe UI", Arial, sans-serif;
      color: #20252E;
      font-size: 11pt;
      line-height: 1.5;
      margin: 0;
    }
    h1 { font-size: 20pt; margin: 0 0 4px; color: #111827; }
    h2 { font-size: 14pt; margin: 18px 0 6px; padding-bottom: 4px; border-bottom: 1.5px solid #168C82; color: #168C82; page-break-after: avoid; }
    h3 { font-size: 12pt; margin: 12px 0 4px; color: #20252E; page-break-after: avoid; }
    h4 { font-size: 10.5pt; margin: 8px 0 4px; color: #374151; page-break-after: avoid; }
    p { margin: 0 0 8px; }
    .muted { color: #657080; font-size: 9.5pt; }
    .metrics {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 8px;
      margin: 12px 0;
      padding: 10px;
      border: 1px solid #E4E8EE;
      border-radius: 6px;
      background: #F7F8FA;
    }
    .metrics div span { display: block; font-size: 8.5pt; color: #657080; }
    .metrics div strong { font-size: 11pt; }
    .box {
      border: 1px solid #E4E8EE;
      border-radius: 6px;
      padding: 10px 12px;
      margin-bottom: 10px;
    }
    .chapter {
      border: 1px solid #E4E8EE;
      border-radius: 6px;
      padding: 12px;
      margin: 10px 0 14px;
      page-break-inside: avoid;
    }
    .topic {
      border-left: 2px solid #168C82;
      padding-left: 10px;
      margin: 8px 0;
    }
    ul { margin: 4px 0 6px; padding-left: 18px; }
    li { margin-bottom: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 9.5pt; }
    th, td { border: 1px solid #E4E8EE; padding: 6px 8px; text-align: left; vertical-align: top; }
    th { background: #F7F8FA; font-weight: 600; }
  </style>
</head>
<body>
  <h1>${escapeHtml(plan.title)}</h1>
  <p class="muted">
    ${plan.subject ? `Subject: ${escapeHtml(plan.subject)} · ` : ""}Version ${escapeHtml(plan.version || 1)} · Generated ${escapeHtml(String(plan.createdAt || new Date().toISOString()).slice(0, 10))}
  </p>
  <p>${escapeHtml(plan.summary)}</p>

  ${metrics ? `
  <div class="metrics">
    <div><span>Phases</span><strong>${escapeHtml(metrics.totalPhases)}</strong></div>
    <div><span>Modules</span><strong>${escapeHtml(metrics.totalModules)}</strong></div>
    <div><span>Chapters</span><strong>${escapeHtml(metrics.totalChapters)}</strong></div>
    <div><span>Topics / Subtopics</span><strong>${escapeHtml(metrics.totalTopics)} / ${escapeHtml(metrics.totalSubtopics)}</strong></div>
    <div><span>Exercises</span><strong>${escapeHtml(metrics.totalExercises)}</strong></div>
    <div><span>Tasks</span><strong>${escapeHtml(metrics.totalTasks)}</strong></div>
    <div><span>Planned / Capacity</span><strong>${escapeHtml(metrics.totalEstimatedHours)}h / ${escapeHtml(metrics.availableCapacityHours)}h</strong></div>
    <div><span>Deadline</span><strong>${escapeHtml(metrics.deadlineDays)} days</strong></div>
  </div>` : ""}

  <div class="box">
    <h4>Study Constraints</h4>
    <p class="muted">
      Deadline: ${escapeHtml(constraints.deadlineDays)} days ·
      Hours/Day: ${escapeHtml(constraints.hoursPerDay)}h ·
      Level: ${escapeHtml(constraints.level || "Beginner")} ·
      Days/Week: ${escapeHtml(constraints.availableDaysPerWeek || 7)} ·
      Unavailable Days: ${escapeHtml((constraints.unavailableDays || []).join(", ") || "None")} ·
      Existing Knowledge: ${escapeHtml(constraints.existingKnowledge || "None")}
    </p>
  </div>

  ${(summary.whatYouWillLearn || summary.whatYouWillPractise || summary.whatYouWillBeAbleToDo) ? `
  <div class="box">
    ${summary.whatYouWillLearn ? `<p><strong>What You Will Learn:</strong> ${escapeHtml(summary.whatYouWillLearn)}</p>` : ""}
    ${summary.whatYouWillPractise ? `<p><strong>What You Will Practise:</strong> ${escapeHtml(summary.whatYouWillPractise)}</p>` : ""}
    ${summary.whatYouWillBeAbleToDo ? `<p><strong>What You Will Be Able To Do:</strong> ${escapeHtml(summary.whatYouWillBeAbleToDo)}</p>` : ""}
  </div>` : ""}

  ${phaseTree.map(phase => `
    <h2>${escapeHtml(phase.phaseName)}</h2>
    ${phase.modules.map(mod => `
      <h3>${escapeHtml(mod.moduleName)}</h3>
      ${mod.chapters.map(ch => `
        <div class="chapter">
          <h4>${escapeHtml(ch.name)}</h4>
          ${ch.description ? `<p class="muted">${escapeHtml(ch.description)}</p>` : ""}
          ${ch.learningObjectives?.length ? `
            <strong>Learning Objectives:</strong>
            <ul>${ch.learningObjectives.map(o => `<li>${escapeHtml(o)}</li>`).join("")}</ul>
          ` : ""}
          ${ch.prerequisites?.length ? `<p class="muted"><strong>Prerequisites:</strong> ${escapeHtml(ch.prerequisites.join(", "))}</p>` : ""}
          ${ch.topicOutlines?.length ? `
            <strong>Topics &amp; Subtopics:</strong>
            ${ch.topicOutlines.map(t => `
              <div class="topic">
                <strong>${escapeHtml(t.topic)}</strong>
                ${t.subtopics?.length ? `<ul>${t.subtopics.map(s => `<li>${escapeHtml(s)}</li>`).join("")}</ul>` : ""}
                ${t.concepts?.length ? `<div class="muted">Concepts: ${escapeHtml(t.concepts.join(", "))}</div>` : ""}
                ${t.example ? `<div class="muted">Example: ${escapeHtml(t.example)}</div>` : ""}
              </div>
            `).join("")}
          ` : ""}
          ${ch.exercises?.length ? `
            <strong>Practical Exercises:</strong>
            <ul>${ch.exercises.map(ex => `<li>${escapeHtml(ex)}</li>`).join("")}</ul>
          ` : ""}
          ${ch.expectedOutcome ? `<p class="muted"><strong>Expected Outcome:</strong> ${escapeHtml(ch.expectedOutcome)}</p>` : ""}
          ${ch.tasks?.length ? `
            <table>
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Task</th>
                  <th>Details &amp; Practice</th>
                  <th>Time</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${ch.tasks.map(t => `
                  <tr>
                    <td>Day ${escapeHtml(t.dayIndex)}</td>
                    <td><strong>${escapeHtml(t.title)}</strong><br/><span class="muted">${escapeHtml(t.category)} · ${escapeHtml(t.difficulty)}</span></td>
                    <td>
                      ${t.description ? `${escapeHtml(t.description)}<br/>` : ""}
                      ${t.practiceActivity ? `<span class="muted">Practice: ${escapeHtml(t.practiceActivity)}</span><br/>` : ""}
                      ${t.deliverable ? `<span class="muted">Deliverable: ${escapeHtml(t.deliverable)}</span>` : ""}
                    </td>
                    <td>${escapeHtml(t.durationMinutes)}m</td>
                    <td>${escapeHtml(t.status)}</td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          ` : ""}
        </div>
      `).join("")}
    `).join("")}
  `).join("")}
</body>
</html>`;

  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 500);
  };

  iframe.contentWindow.onafterprint = cleanup;
  setTimeout(() => {
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  }, 150);
}
