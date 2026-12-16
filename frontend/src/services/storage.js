const KEYS = {
  PLANS: "p2p_plans_v2",
  ACTIVE_PLAN_ID: "p2p_active_plan_id_v2",
  TOPICS: "p2p_topics_v2",
  ATTEMPTS: "p2p_attempts_v2",
  SETTINGS: "p2p_settings_v2",
  ASSESSMENTS: "p2p_assessments_v2",
  ASSESSMENT_ATTEMPTS: "p2p_assessment_attempts_v2"
};

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export const storage = {
  getPlans: () => readJson(KEYS.PLANS, []),
  savePlans: (plans) => writeJson(KEYS.PLANS, plans),

  getActivePlanId: () => localStorage.getItem(KEYS.ACTIVE_PLAN_ID) || null,
  setActivePlanId: (id) => {
    if (id) localStorage.setItem(KEYS.ACTIVE_PLAN_ID, id);
    else localStorage.removeItem(KEYS.ACTIVE_PLAN_ID);
  },

  getTopics: () => readJson(KEYS.TOPICS, []),
  saveTopics: (topics) => writeJson(KEYS.TOPICS, topics),

  getAttempts: () => readJson(KEYS.ATTEMPTS, []),
  saveAttempts: (attempts) => writeJson(KEYS.ATTEMPTS, attempts),

  getAssessments: () => readJson(KEYS.ASSESSMENTS, []),
  saveAssessments: (assessments) => writeJson(KEYS.ASSESSMENTS, assessments),

  getAssessmentAttempts: () => readJson(KEYS.ASSESSMENT_ATTEMPTS, []),
  saveAssessmentAttempts: (attempts) => writeJson(KEYS.ASSESSMENT_ATTEMPTS, attempts),

  getSettings: () =>
    readJson(KEYS.SETTINGS, {
      useDemoMode: false,
      currentDayIndex: 1,
      intervalPolicy: [1, 3, 7, 14, 30],
      theme: "bioforge"
    }),
  saveSettings: (settings) => writeJson(KEYS.SETTINGS, settings),

  clearAll: () => {
    Object.values(KEYS).forEach(k => localStorage.removeItem(k));
  }
};
