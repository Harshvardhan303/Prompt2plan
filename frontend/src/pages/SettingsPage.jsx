import { useState } from "react";

export default function SettingsPage({
  settings,
  onUpdateSettings,
  onClearAll
}) {
  const [intervalsInput, setIntervalsInput] = useState(
    (settings.intervalPolicy || [1, 3, 7, 14, 30]).join(", ")
  );
  const [savedMsg, setSavedMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  function handleSaveIntervals(e) {
    e.preventDefault();
    setSavedMsg("");
    setErrorMsg("");
    const parsed = intervalsInput
      .split(",")
      .map(s => Number(s.trim()))
      .filter(n => Number.isInteger(n) && n >= 1 && n <= 180);

    if (parsed.length === 0) {
      setErrorMsg("Enter at least one valid day interval (e.g. 1, 3, 7, 14, 30).");
      return;
    }

    const sorted = Array.from(new Set(parsed)).sort((a, b) => a - b);
    onUpdateSettings({ ...settings, intervalPolicy: sorted });
    setIntervalsInput(sorted.join(", "));
    setSavedMsg("Revision intervals updated.");
  }

  return (
    <div className="page-stack">
      <header className="page-header">
        <div>
          <h1>Settings</h1>
          <p className="muted">Configure revision intervals and manage your local learning data.</p>
        </div>
      </header>

      <section className="surface">
        <div className="section-block" style={{ paddingTop: 0 }}>
          <h2>Appearance</h2>
          <p className="muted small">Switch between Graphite (BioForge-inspired) and Light themes.</p>
          <div className="header-actions mt-sm">
            <button
              type="button"
              className={settings.theme !== "light" ? "btn-primary small" : "btn-secondary small"}
              onClick={() => onUpdateSettings({ ...settings, theme: "bioforge" })}
            >
              Graphite
            </button>
            <button
              type="button"
              className={settings.theme === "light" ? "btn-primary small" : "btn-secondary small"}
              onClick={() => onUpdateSettings({ ...settings, theme: "light" })}
            >
              Light
            </button>
          </div>
        </div>

        <div className="section-block">
          <h2>Revision Preferences</h2>
          <p className="muted small">
            Configure spaced-repetition intervals in days. Future intervals adapt automatically from quiz performance.
          </p>
          <form onSubmit={handleSaveIntervals} className="nl-row mt-sm">
            <input
              value={intervalsInput}
              onChange={(e) => setIntervalsInput(e.target.value)}
              aria-label="Revision intervals in days"
            />
            <button type="submit" className="btn-primary">Save Intervals</button>
          </form>
          {savedMsg && <div className="notice success mt-sm">{savedMsg}</div>}
          {errorMsg && <div className="notice error mt-sm">{errorMsg}</div>}
        </div>

        <div className="section-block">
          <h2>Local Data</h2>
          <p className="muted small">
            Your plans, task completion, assessments, and revision history are stored in this browser.
          </p>
          <div className="header-actions mt-sm">
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                if (window.confirm("Clear all saved plans, assessments, topics, and revision history from this browser?")) {
                  onClearAll();
                }
              }}
            >
              Clear Local Data
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
