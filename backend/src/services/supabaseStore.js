function assertOk({ data, error }) {
  if (error) {
    throw new Error(`Supabase query failed: ${error.message}`);
  }
  return data;
}

function mapPlanRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    constraints: row.constraints,
    plan: row.plan,
    mode: row.mode,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function mapTopicRow(row) {
  if (!row) return null;
  return {
    topicId: row.topic_id,
    planId: row.plan_id,
    topicName: row.topic_name,
    sourceTaskId: row.source_task_id,
    prerequisiteTopicIds: row.prerequisite_topic_ids || [],
    learnedAt: row.learned_at,
    lastReviewedAt: row.last_reviewed_at,
    nextReviewAt: row.next_review_at,
    reviewIntervalDays: row.review_interval_days,
    reviewCount: row.review_count,
    lastRecallScore: row.last_recall_score !== null ? Number(row.last_recall_score) : null,
    status: row.status
  };
}

function mapAttemptRow(row) {
  if (!row) return null;
  return {
    attemptId: row.attempt_id,
    planId: row.plan_id,
    topicId: row.topic_id,
    topicName: row.topic_name,
    revisionDate: row.revision_date,
    method: row.method,
    questionsAttempted: row.questions_attempted,
    correctAnswers: row.correct_answers,
    partialAnswers: Number(row.partial_answers || 0),
    incorrectAnswers: row.incorrect_answers,
    recallScore: Number(row.recall_score),
    userExplanation: row.user_explanation || "",
    nextScheduledReviewAt: row.next_scheduled_review_at
  };
}

function mapAssessmentRow(row) {
  if (!row) return null;
  return {
    assessmentId: row.assessment_id,
    planId: row.plan_id,
    level: row.level,
    unitId: row.unit_id,
    unitTitle: row.unit_title,
    moduleName: row.module_name,
    chapterId: row.chapter_id,
    topics: row.topics || [],
    status: row.status,
    questions: row.questions || [],
    currentAttempt: row.current_attempt || null,
    attemptsCount: row.attempts_count || 0,
    lastScorePercent: row.last_score_percent,
    weakTopics: row.weak_topics || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at
  };
}

function mapAssessmentAttemptRow(row) {
  if (!row) return null;
  return {
    attemptId: row.attempt_id,
    assessmentId: row.assessment_id,
    planId: row.plan_id,
    level: row.level,
    unitId: row.unit_id,
    unitTitle: row.unit_title,
    completedAt: row.completed_at,
    totalQuestions: row.total_questions,
    correctAnswers: row.correct_answers,
    incorrectAnswers: row.incorrect_answers,
    scorePercent: row.score_percent,
    topicBreakdown: row.topic_breakdown || [],
    weakTopics: row.weak_topics || [],
    answers: row.answers || {}
  };
}

function mapQuizSessionRow(row) {
  if (!row) return null;
  return {
    sessionId: row.session_id,
    topicId: row.topic_id,
    topicName: row.topic_name,
    interleave: row.interleave,
    questions: row.questions || [],
    answers: row.answers || {},
    createdAt: row.created_at
  };
}

export class SupabasePlanStore {
  constructor(supabaseClient) {
    this.db = supabaseClient;
  }

  /**
   * Enforce user ownership before upserting with service-role credentials,
   * preventing primary-key collisions from overwriting another user's row.
   */
  async assertRowOwnership(table, idColumn, idValue, userId) {
    const existing = assertOk(
      await this.db
        .from(table)
        .select("user_id")
        .eq(idColumn, idValue)
        .maybeSingle()
    );
    if (existing && existing.user_id !== userId) {
      const err = new Error("Forbidden: record belongs to another user.");
      err.status = 403;
      err.code = "FORBIDDEN";
      throw err;
    }
  }

  async listPlans(userId) {
    const data = assertOk(
      await this.db
        .from("plans")
        .select("*")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false })
    );
    return (data || []).map(mapPlanRow);
  }

  async getPlan(id, userId) {
    const data = assertOk(
      await this.db
        .from("plans")
        .select("*")
        .eq("id", id)
        .eq("user_id", userId)
        .maybeSingle()
    );
    return mapPlanRow(data);
  }

  async savePlan(planRecord, userId) {
    await this.assertRowOwnership("plans", "id", planRecord.id, userId);
    const data = assertOk(
      await this.db
        .from("plans")
        .upsert(
          {
            id: planRecord.id,
            user_id: userId,
            constraints: planRecord.constraints,
            plan: planRecord.plan,
            mode: planRecord.mode || "live",
            status: planRecord.status || "active",
            created_at: planRecord.createdAt || new Date().toISOString(),
            updated_at: planRecord.updatedAt || new Date().toISOString()
          },
          { onConflict: "id" }
        )
        .select()
        .single()
    );
    return mapPlanRow(data);
  }

  async updateTaskStatus(taskId, status, planId = null, userId) {
    const plans = planId ? [await this.getPlan(planId, userId)].filter(Boolean) : await this.listPlans(userId);
    for (const planRecord of plans) {
      for (const m of planRecord.plan?.milestones || []) {
        const task = (m.tasks || []).find(t => t.id === taskId);
        if (task) {
          task.status = status;
          planRecord.updatedAt = new Date().toISOString();
          const saved = await this.savePlan(planRecord, userId);
          return { planRecord: saved, task };
        }
      }
    }
    return null;
  }

  async listTopics(planId = null, userId) {
    let query = this.db.from("topics").select("*").eq("user_id", userId);
    if (planId) query = query.eq("plan_id", planId);
    const data = assertOk(await query);
    return (data || []).map(mapTopicRow);
  }

  async upsertTopic(topic, userId) {
    await this.assertRowOwnership("topics", "topic_id", topic.topicId, userId);
    const data = assertOk(
      await this.db
        .from("topics")
        .upsert(
          {
            topic_id: topic.topicId,
            user_id: userId,
            plan_id: topic.planId,
            topic_name: topic.topicName,
            source_task_id: topic.sourceTaskId,
            prerequisite_topic_ids: topic.prerequisiteTopicIds || [],
            learned_at: topic.learnedAt,
            last_reviewed_at: topic.lastReviewedAt,
            next_review_at: topic.nextReviewAt,
            review_interval_days: topic.reviewIntervalDays,
            review_count: topic.reviewCount,
            last_recall_score: topic.lastRecallScore,
            status: topic.status
          },
          { onConflict: "topic_id" }
        )
        .select()
        .single()
    );
    return mapTopicRow(data);
  }

  async replaceTopicsForPlan(planId, nextTopics, userId) {
    for (const t of nextTopics) {
      await this.upsertTopic({ ...t, planId }, userId);
    }
  }

  async listAttempts(planId = null, userId) {
    let query = this.db.from("revision_attempts").select("*").eq("user_id", userId);
    if (planId) query = query.eq("plan_id", planId);
    const data = assertOk(await query);
    return (data || []).map(mapAttemptRow);
  }

  async addAttempt(attempt, userId) {
    const data = assertOk(
      await this.db
        .from("revision_attempts")
        .insert({
          attempt_id: attempt.attemptId,
          user_id: userId,
          plan_id: attempt.planId,
          topic_id: attempt.topicId,
          topic_name: attempt.topicName,
          revision_date: attempt.revisionDate,
          method: attempt.method,
          questions_attempted: attempt.questionsAttempted,
          correct_answers: attempt.correctAnswers,
          partial_answers: attempt.partialAnswers || 0,
          incorrect_answers: attempt.incorrectAnswers,
          recall_score: attempt.recallScore,
          user_explanation: attempt.userExplanation || "",
          next_scheduled_review_at: attempt.nextScheduledReviewAt
        })
        .select()
        .single()
    );
    return mapAttemptRow(data);
  }

  async saveQuizSession(session, userId) {
    await this.assertRowOwnership("quiz_sessions", "session_id", session.sessionId, userId);
    const data = assertOk(
      await this.db
        .from("quiz_sessions")
        .upsert(
          {
            session_id: session.sessionId,
            user_id: userId,
            topic_id: session.topicId,
            topic_name: session.topicName,
            interleave: Boolean(session.interleave),
            questions: session.questions || [],
            answers: session.answers || {},
            created_at: session.createdAt || new Date().toISOString()
          },
          { onConflict: "session_id" }
        )
        .select()
        .single()
    );
    return mapQuizSessionRow(data);
  }

  async getQuizSession(sessionId, userId) {
    const data = assertOk(
      await this.db
        .from("quiz_sessions")
        .select("*")
        .eq("session_id", sessionId)
        .eq("user_id", userId)
        .maybeSingle()
    );
    return mapQuizSessionRow(data);
  }

  async listAssessments(planId = null, userId) {
    let query = this.db.from("assessments").select("*").eq("user_id", userId);
    if (planId) query = query.eq("plan_id", planId);
    const data = assertOk(await query);
    return (data || []).map(mapAssessmentRow);
  }

  async getAssessment(assessmentId, userId) {
    const data = assertOk(
      await this.db
        .from("assessments")
        .select("*")
        .eq("assessment_id", assessmentId)
        .eq("user_id", userId)
        .maybeSingle()
    );
    return mapAssessmentRow(data);
  }

  async upsertAssessment(assessment, userId) {
    await this.assertRowOwnership("assessments", "assessment_id", assessment.assessmentId, userId);
    const data = assertOk(
      await this.db
        .from("assessments")
        .upsert(
          {
            assessment_id: assessment.assessmentId,
            user_id: userId,
            plan_id: assessment.planId,
            level: assessment.level,
            unit_id: assessment.unitId,
            unit_title: assessment.unitTitle,
            module_name: assessment.moduleName || null,
            chapter_id: assessment.chapterId || null,
            topics: assessment.topics || [],
            status: assessment.status,
            questions: assessment.questions || [],
            current_attempt: assessment.currentAttempt || null,
            attempts_count: assessment.attemptsCount || 0,
            last_score_percent: assessment.lastScorePercent ?? null,
            weak_topics: assessment.weakTopics || [],
            created_at: assessment.createdAt || new Date().toISOString(),
            updated_at: assessment.updatedAt || new Date().toISOString(),
            completed_at: assessment.completedAt || null
          },
          { onConflict: "assessment_id" }
        )
        .select()
        .single()
    );
    return mapAssessmentRow(data);
  }

  async listAssessmentAttempts(planId = null, assessmentId = null, userId) {
    let query = this.db.from("assessment_attempts").select("*").eq("user_id", userId);
    if (planId) query = query.eq("plan_id", planId);
    if (assessmentId) query = query.eq("assessment_id", assessmentId);
    const data = assertOk(await query);
    return (data || []).map(mapAssessmentAttemptRow);
  }

  async addAssessmentAttempt(attempt, userId) {
    const data = assertOk(
      await this.db
        .from("assessment_attempts")
        .insert({
          attempt_id: attempt.attemptId,
          user_id: userId,
          assessment_id: attempt.assessmentId,
          plan_id: attempt.planId,
          level: attempt.level,
          unit_id: attempt.unitId,
          unit_title: attempt.unitTitle,
          completed_at: attempt.completedAt,
          total_questions: attempt.totalQuestions,
          correct_answers: attempt.correctAnswers,
          incorrect_answers: attempt.incorrectAnswers,
          score_percent: attempt.scorePercent,
          topic_breakdown: attempt.topicBreakdown || [],
          weak_topics: attempt.weakTopics || [],
          answers: attempt.answers || {}
        })
        .select()
        .single()
    );
    return mapAssessmentAttemptRow(data);
  }
}
