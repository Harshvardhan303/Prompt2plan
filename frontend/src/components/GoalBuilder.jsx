import { useState } from "react";
import { api } from "../services/api";

const EMPTY_CONSTRAINTS = {
  title: "",
  description: "",
  targetOutcome: "",
  deadlineDays: "",
  hoursPerDay: "",
  availableDaysPerWeek: 7,
  unavailableDays: [],
  preferredWindows: "",
  unavailableHours: "",
  breakPreferences: "",
  level: "Beginner",
  existingKnowledge: "",
  restrictions: ""
};

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function GoalBuilder({ useDemoMode, onPlanCreated, onCancel }) {
  const [rawInput, setRawInput] = useState("");
  const [constraints, setConstraints] = useState(EMPTY_CONSTRAINTS);
  const [missingFields, setMissingFields] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const [feasibilityWarning, setFeasibilityWarning] = useState(null);

  async function handleAnalyze(e) {
    e.preventDefault();
    if (!rawInput.trim()) return;
    setAnalyzing(true);
    setError("");
    try {
      const res = await api.analyzeGoal(rawInput, useDemoMode);
      const ex = res.extracted || {};
      setConstraints(prev => ({
        ...prev,
        title: ex.title || prev.title,
        description: ex.description || prev.description,
        targetOutcome: ex.targetOutcome || prev.targetOutcome,
        deadlineDays: ex.deadlineDays ?? prev.deadlineDays,
        hoursPerDay: ex.hoursPerDay ?? prev.hoursPerDay,
        availableDaysPerWeek: ex.availableDaysPerWeek ?? prev.availableDaysPerWeek,
        unavailableDays: ex.unavailableDays?.length ? ex.unavailableDays : prev.unavailableDays,
        preferredWindows: ex.preferredWindows || prev.preferredWindows,
        unavailableHours: ex.unavailableHours || prev.unavailableHours,
        breakPreferences: ex.breakPreferences || prev.breakPreferences,
        level: ex.level || prev.level,
        existingKnowledge: ex.existingKnowledge || prev.existingKnowledge,
        restrictions: ex.restrictions || prev.restrictions
      }));
      setMissingFields(res.missingFields || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setAnalyzing(false);
    }
  }

  function updateField(name, value) {
    setConstraints(prev => ({ ...prev, [name]: value }));
    setMissingFields(prev => prev.filter(f => f !== name));
  }

  function toggleUnavailableDay(day) {
    setConstraints(prev => {
      const exists = prev.unavailableDays.includes(day);
      const nextDays = exists
        ? prev.unavailableDays.filter(d => d !== day)
        : [...prev.unavailableDays, day];
      return {
        ...prev,
        unavailableDays: nextDays,
        availableDaysPerWeek: Math.max(1, 7 - nextDays.length)
      };
    });
  }

  async function handleGenerate(e, forceDemo = false) {
    e.preventDefault();
    if (!constraints.title.trim()) {
      setError("Goal title is required.");
      return;
    }
    if (!constraints.deadlineDays || Number(constraints.deadlineDays) < 1) {
      setError("Please enter a valid deadline in days.");
      return;
    }
    if (!constraints.hoursPerDay || Number(constraints.hoursPerDay) < 0.25) {
      setError("Please enter available hours per day.");
      return;
    }

    setGenerating(true);
    setError("");
    setFeasibilityWarning(null);
    try {
      const payload = {
        ...constraints,
        deadlineDays: Number(constraints.deadlineDays),
        hoursPerDay: Number(constraints.hoursPerDay),
        availableDaysPerWeek: Number(constraints.availableDaysPerWeek || 7)
      };
      const res = await api.generatePlan(payload, forceDemo || useDemoMode);
      if (res.feasibility && !res.feasibility.feasible) {
        setFeasibilityWarning(res.feasibility);
      }
      onPlanCreated(res);
    } catch (err) {
      if (err.status === 500 && err.message.startsWith("Request failed")) {
        setError("Backend server is not reachable on port 5000. Start it with 'npm run dev' in prompt2plan/backend.");
      } else {
        setError(err.message);
      }
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="surface form-card">
      <div className="section-head">
        <div>
          <h2>Create a Learning Plan</h2>
          <p className="muted small">Enter your goal and study constraints to build a structured roadmap.</p>
        </div>
        {onCancel && (
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>

      <form onSubmit={handleAnalyze} className="nl-box">
        <label>
          Describe your goal (optional quick-fill)
          <div className="nl-row">
            <input
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
            />
            <button type="submit" className="btn-secondary" disabled={analyzing || !rawInput.trim()}>
              {analyzing ? "Extracting..." : "Extract"}
            </button>
          </div>
        </label>
        {missingFields.length > 0 && (
          <div className="alert warning">
            Please fill in: <strong>{missingFields.join(", ")}</strong>.
          </div>
        )}
      </form>

      <form onSubmit={(e) => handleGenerate(e, false)} className="grid-form">
        <label className="span-2">
          Goal Title *
          <input
            required
            value={constraints.title}
            onChange={(e) => updateField("title", e.target.value)}
          />
        </label>

        <label>
          Deadline (days) *
          <input
            required
            type="number"
            min="1"
            max="365"
            value={constraints.deadlineDays}
            onChange={(e) => updateField("deadlineDays", e.target.value)}
          />
        </label>

        <label>
          Available Hours / Day *
          <input
            required
            type="number"
            min="0.5"
            max="16"
            step="0.5"
            value={constraints.hoursPerDay}
            onChange={(e) => updateField("hoursPerDay", e.target.value)}
          />
        </label>

        <label>
          Proficiency Level
          <select value={constraints.level} onChange={(e) => updateField("level", e.target.value)}>
            <option>Beginner</option>
            <option>Intermediate</option>
            <option>Advanced</option>
          </select>
        </label>

        <label>
          Existing Knowledge
          <input
            value={constraints.existingKnowledge}
            onChange={(e) => updateField("existingKnowledge", e.target.value)}
          />
        </label>

        <div className="span-2">
          <span className="field-label">Unavailable Days</span>
          <div className="chip-row">
            {WEEKDAYS.map(day => {
              const active = constraints.unavailableDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  className={`chip-btn ${active ? "active" : ""}`}
                  onClick={() => toggleUnavailableDay(day)}
                >
                  {day.slice(0, 3)}
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="alert error span-2">
            <div>{error}</div>
            {!useDemoMode && (
              <button
                type="button"
                className="btn-secondary small"
                onClick={(e) => handleGenerate(e, true)}
                disabled={generating}
              >
                Generate with Demo Mode Instead
              </button>
            )}
          </div>
        )}

        {feasibilityWarning && (
          <div className="alert warning span-2">
            <strong>Schedule Feasibility Warning:</strong> {feasibilityWarning.reason}
          </div>
        )}

        {generating && (
          <div className="skeleton-stack span-2" aria-busy="true" aria-label="Building roadmap">
            <div className="skeleton-line" style={{ width: "40%" }} />
            <div className="skeleton-box" />
            <div className="skeleton-box" />
          </div>
        )}

        <div className="form-actions span-2">
          <button type="submit" className="btn-primary" disabled={generating}>
            {generating ? "Generating & Scheduling..." : "Generate Plan"}
          </button>
        </div>
      </form>
    </div>
  );
}
