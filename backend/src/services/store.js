import fs from "node:fs";
import path from "node:path";

/**
 * File-backed JSON repository structured with a clean interface
 * so MongoDB can replace it later without changing API routes.
 */
export class JsonPlanStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.state = {
      plans: [],
      topics: [],
      attempts: [],
      quizSessions: [],
      assessments: [],
      assessmentAttempts: []
    };
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, "utf8");
        const parsed = JSON.parse(raw);
        this.state = {
          plans: Array.isArray(parsed.plans) ? parsed.plans : [],
          topics: Array.isArray(parsed.topics) ? parsed.topics : [],
          attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
          quizSessions: Array.isArray(parsed.quizSessions) ? parsed.quizSessions : [],
          assessments: Array.isArray(parsed.assessments) ? parsed.assessments : [],
          assessmentAttempts: Array.isArray(parsed.assessmentAttempts) ? parsed.assessmentAttempts : []
        };
      }
    } catch {
      this.state = {
        plans: [],
        topics: [],
        attempts: [],
        quizSessions: [],
        assessments: [],
        assessmentAttempts: []
      };
    }
  }

  _save() {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    fs.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), "utf8");
  }

  listPlans() {
    return this.state.plans;
  }

  getPlan(id) {
    return this.state.plans.find(p => p.id === id) || null;
  }

  savePlan(planRecord) {
    const idx = this.state.plans.findIndex(p => p.id === planRecord.id);
    if (idx >= 0) {
      this.state.plans[idx] = planRecord;
    } else {
      this.state.plans.unshift(planRecord);
    }
    this._save();
    return planRecord;
  }

  updateTaskStatus(taskId, status, planId = null) {
    for (const planRecord of this.state.plans) {
      if (planId && planRecord.id !== planId) continue;
      for (const m of planRecord.plan?.milestones || []) {
        const task = (m.tasks || []).find(t => t.id === taskId);
        if (task) {
          task.status = status;
          planRecord.updatedAt = new Date().toISOString();
          this._save();
          return { planRecord, task };
        }
      }
    }
    return null;
  }

  listTopics(planId = null) {
    if (!planId) return this.state.topics;
    return this.state.topics.filter(t => t.planId === planId);
  }

  upsertTopic(topic) {
    const idx = this.state.topics.findIndex(t => t.topicId === topic.topicId);
    if (idx >= 0) {
      this.state.topics[idx] = topic;
    } else {
      this.state.topics.push(topic);
    }
    this._save();
    return topic;
  }

  replaceTopicsForPlan(planId, nextTopics) {
    this.state.topics = [
      ...this.state.topics.filter(t => t.planId !== planId),
      ...nextTopics
    ];
    this._save();
  }

  listAttempts(planId = null) {
    if (!planId) return this.state.attempts;
    return this.state.attempts.filter(a => a.planId === planId);
  }

  addAttempt(attempt) {
    this.state.attempts.push(attempt);
    this._save();
    return attempt;
  }

  saveQuizSession(session) {
    const idx = this.state.quizSessions.findIndex(s => s.sessionId === session.sessionId);
    if (idx >= 0) {
      this.state.quizSessions[idx] = session;
    } else {
      this.state.quizSessions.unshift(session);
      if (this.state.quizSessions.length > 50) {
        this.state.quizSessions = this.state.quizSessions.slice(0, 50);
      }
    }
    this._save();
    return session;
  }

  getQuizSession(sessionId) {
    return this.state.quizSessions.find(s => s.sessionId === sessionId) || null;
  }

  listAssessments(planId = null) {
    if (!planId) return this.state.assessments;
    return this.state.assessments.filter(a => a.planId === planId);
  }

  getAssessment(assessmentId) {
    return this.state.assessments.find(a => a.assessmentId === assessmentId) || null;
  }

  upsertAssessment(assessment) {
    const idx = this.state.assessments.findIndex(a => a.assessmentId === assessment.assessmentId);
    if (idx >= 0) {
      this.state.assessments[idx] = assessment;
    } else {
      this.state.assessments.push(assessment);
    }
    this._save();
    return assessment;
  }

  listAssessmentAttempts(planId = null, assessmentId = null) {
    return this.state.assessmentAttempts.filter(a => {
      if (planId && a.planId !== planId) return false;
      if (assessmentId && a.assessmentId !== assessmentId) return false;
      return true;
    });
  }

  addAssessmentAttempt(attempt) {
    this.state.assessmentAttempts.push(attempt);
    this._save();
    return attempt;
  }
}
