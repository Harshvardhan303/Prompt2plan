import { supabase } from "./supabaseClient";

const API_BASE = import.meta.env.VITE_API_URL
  ? `${import.meta.env.VITE_API_URL.replace(/\/$/, "")}/api`
  : "/api";

async function request(path, options = {}) {
  let authHeaders = {};
  if (supabase) {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (token) {
      authHeaders = { Authorization: `Bearer ${token}` };
    }
  }

  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
      ...(options.headers || {})
    },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
}

export const api = {
  health: () => request("/health"),
  analyzeGoal: (rawInput, useDemo = false) =>
    request("/analyze-goal", {
      method: "POST",
      body: JSON.stringify({ rawInput, useDemo })
    }),
  generatePlan: (constraints, useDemo = false) =>
    request("/generate-plan", {
      method: "POST",
      body: JSON.stringify({ constraints, useDemo })
    }),
  replan: (payload) =>
    request("/replan", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  updateTaskStatus: (taskId, status, planId) =>
    request(`/tasks/${encodeURIComponent(taskId)}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status, planId })
    }),
  createTopic: (payload) =>
    request("/memory/topics", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  generateRecall: (payload) =>
    request("/memory/recall", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  checkMcqAnswer: (payload) =>
    request("/memory/answer", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  submitReview: (payload) =>
    request("/memory/review", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  rescheduleMissedRevisions: (payload) =>
    request("/memory/reschedule-missed", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  getPlans: () => request("/plans"),
  getPlanMemory: (planId) => request(`/plans/${encodeURIComponent(planId)}/memory`),
  getPlanAssessments: (planId) =>
    request(`/plans/${encodeURIComponent(planId)}/assessments`),
  triggerAssessments: (payload) =>
    request("/assessments/trigger", {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  generateAssessment: (assessmentId, payload) =>
    request(`/assessments/${encodeURIComponent(assessmentId)}/generate`, {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  submitAssessmentAnswer: (assessmentId, payload) =>
    request(`/assessments/${encodeURIComponent(assessmentId)}/answer`, {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  completeAssessment: (assessmentId, payload = {}) =>
    request(`/assessments/${encodeURIComponent(assessmentId)}/complete`, {
      method: "POST",
      body: JSON.stringify(payload)
    }),
  retakeAssessment: (assessmentId) =>
    request(`/assessments/${encodeURIComponent(assessmentId)}/retake`, {
      method: "POST",
      body: JSON.stringify({})
    }),
  updateAssessmentPosition: (assessmentId, currentIndex) =>
    request(`/assessments/${encodeURIComponent(assessmentId)}/position`, {
      method: "PATCH",
      body: JSON.stringify({ currentIndex })
    }),
  migrateLocalData: (payload) =>
    request("/migrate-local", {
      method: "POST",
      body: JSON.stringify(payload)
    })
};
