import { z } from "zod";

export const TaskStatusEnum = z.enum(["pending", "in_progress", "completed", "missed"]);
export const TaskPriorityEnum = z.enum(["low", "medium", "high"]);
export const TaskDifficultyEnum = z.enum(["beginner", "intermediate", "advanced"]);
export const TaskCategoryEnum = z.enum(["learning", "practice", "review", "project", "revision"]);

export const GoalConstraintsSchema = z.object({
  title: z.string().trim().min(2, "Goal title is required."),
  description: z.string().trim().optional().default(""),
  targetOutcome: z.string().trim().optional().default(""),
  deadlineDays: z.coerce.number().int().min(1).max(365),
  hoursPerDay: z.coerce.number().min(0.25).max(16),
  availableDaysPerWeek: z.coerce.number().int().min(1).max(7).default(7),
  unavailableDays: z.array(z.string().trim()).max(14).optional().default([]),
  preferredWindows: z.string().trim().optional().default(""),
  unavailableHours: z.string().trim().optional().default(""),
  breakPreferences: z.string().trim().optional().default(""),
  level: z.enum(["Beginner", "Intermediate", "Advanced"]).default("Beginner"),
  existingKnowledge: z.string().trim().optional().default(""),
  restrictions: z.string().trim().optional().default("")
});

export const AnalyzeGoalRequestSchema = z.object({
  rawInput: z.string().trim().min(3, "Please enter a goal description."),
  useDemo: z.boolean().optional().default(false)
});

export const TopicOutlineSchema = z.object({
  topic: z.string().trim().min(1),
  subtopics: z.array(z.string().trim()).max(50).default([]),
  concepts: z.array(z.string().trim()).max(50).default([]),
  example: z.string().trim().default("")
});

export const TaskSchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().trim().min(1),
  description: z.string().trim().default(""),
  dayIndex: z.coerce.number().int().min(1),
  durationMinutes: z.coerce.number().int().min(5).max(960),
  priority: TaskPriorityEnum.default("medium"),
  difficulty: TaskDifficultyEnum.default("beginner"),
  category: TaskCategoryEnum.default("learning"),
  prerequisiteIds: z.array(z.string().trim()).max(50).default([]),
  instructions: z.array(z.string().trim()).max(50).default([]),
  practiceActivity: z.string().trim().default(""),
  deliverable: z.string().trim().default(""),
  successCriteria: z.array(z.string().trim()).max(50).default([]),
  topics: z.array(z.string().trim()).max(50).default([]),
  subtopics: z.array(z.string().trim()).max(50).default([]),
  status: TaskStatusEnum.default("pending"),
  scheduledWindow: z.string().trim().optional(),
  revisionTopicId: z.string().trim().optional()
});

export const MilestoneSchema = z.object({
  id: z.string().trim().min(1),
  phase: z.string().trim().default("Phase 1"),
  module: z.string().trim().min(1),
  name: z.string().trim().min(1),
  description: z.string().trim().default(""),
  weekNumber: z.coerce.number().int().min(1).default(1),
  learningObjectives: z.array(z.string().trim()).max(50).default([]),
  prerequisites: z.array(z.string().trim()).max(50).default([]),
  topics: z.array(z.string().trim()).max(50).default([]),
  topicOutlines: z.array(TopicOutlineSchema).max(50).default([]),
  exercises: z.array(z.string().trim()).max(50).default([]),
  expectedOutcome: z.string().trim().default(""),
  tasks: z.array(TaskSchema).min(1).max(200)
});

export const PlanExplanatorySummarySchema = z.object({
  whatYouWillLearn: z.string().trim().default(""),
  whatYouWillPractise: z.string().trim().default(""),
  whatYouWillBeAbleToDo: z.string().trim().default("")
});

export const AIPlanOutputSchema = z.object({
  title: z.string().trim().min(1),
  subject: z.string().trim().default(""),
  summary: z.string().trim().min(1),
  durationDays: z.coerce.number().int().min(1),
  dailyMinutes: z.coerce.number().int().min(15),
  learningPhases: z.array(z.string().trim()).max(50).default([]),
  planSummary: PlanExplanatorySummarySchema.default({
    whatYouWillLearn: "",
    whatYouWillPractise: "",
    whatYouWillBeAbleToDo: ""
  }),
  milestones: z.array(MilestoneSchema).min(1).max(100)
});

export const GeneratePlanRequestSchema = z.object({
  constraints: GoalConstraintsSchema,
  useDemo: z.boolean().optional().default(false)
});

export const ValidatePlanRequestSchema = z.object({
  plan: AIPlanOutputSchema,
  constraints: GoalConstraintsSchema,
  revisions: z.array(z.any()).max(200).optional().default([])
});

export const ReplanRequestSchema = z.object({
  planId: z.string().trim().optional(),
  constraints: GoalConstraintsSchema,
  currentPlan: AIPlanOutputSchema.passthrough(),
  dueRevisions: z.array(z.any()).max(200).optional().default([]),
  currentDayIndex: z.coerce.number().int().min(1).default(1),
  useDemo: z.boolean().optional().default(false)
});

export const UpdateTaskStatusSchema = z.object({
  planId: z.string().trim().optional(),
  status: TaskStatusEnum
});

export const CreateTopicSchema = z.object({
  planId: z.string().trim().optional(),
  topicName: z.string().trim().min(1),
  sourceTaskId: z.string().trim().min(1),
  learnedAt: z.string().trim().optional(),
  prerequisiteTopicIds: z.array(z.string().trim()).max(50).optional().default([])
});

export const RecallRequestSchema = z.object({
  topicId: z.string().trim().min(1),
  topicName: z.string().trim().min(1),
  studyContext: z.string().trim().optional().default(""),
  relatedTopics: z.array(z.string().trim()).max(50).optional().default([]),
  interleave: z.boolean().optional().default(false),
  useDemo: z.boolean().optional().default(false)
});

export const McqOptionSchema = z.object({
  id: z.enum(["A", "B", "C", "D"]),
  text: z.string().trim().min(1)
});

export const McqQuestionSchema = z
  .object({
    id: z.string().trim().min(1),
    topicId: z.string().trim().min(1).optional(),
    topicName: z.string().trim().min(1).optional(),
    topic: z.string().trim().min(1).optional(),
    question: z.string().trim().min(5),
    options: z.array(McqOptionSchema).length(4),
    correctOptionId: z.enum(["A", "B", "C", "D"]),
    hint: z.string().trim().optional().default(""),
    explanation: z.string().trim().min(3),
    difficulty: TaskDifficultyEnum.default("beginner")
  })
  .superRefine((q, ctx) => {
    const ids = new Set(q.options.map(o => o.id));
    if (ids.size !== 4) {
      ctx.addIssue({ code: "custom", message: "MCQ options must have unique IDs A, B, C, D." });
    }
    if (!ids.has(q.correctOptionId)) {
      ctx.addIssue({ code: "custom", message: "correctOptionId must match one of the 4 options." });
    }
  });

export const RecallSetSchema = z.object({
  questions: z.array(McqQuestionSchema).min(1).max(20)
});

export const CheckAnswerRequestSchema = z.object({
  sessionId: z.string().trim().min(1),
  questionId: z.string().trim().min(1),
  selectedOptionId: z.enum(["A", "B", "C", "D"])
});

export const ReviewSubmissionSchema = z.object({
  planId: z.string().trim().optional(),
  topicId: z.string().trim().min(1),
  method: z.enum(["active_recall", "feynman", "interleaving"]).default("active_recall"),
  questionsAttempted: z.coerce.number().int().min(1),
  correctAnswers: z.coerce.number().min(0),
  partialAnswers: z.coerce.number().min(0).default(0),
  incorrectAnswers: z.coerce.number().min(0),
  userExplanation: z.string().trim().optional().default(""),
  reviewDate: z.string().trim().optional(),
  policyIntervals: z.array(z.coerce.number().int().min(1).max(180)).min(1).max(20).optional()
});

export const FeynmanExplainSchema = z.object({
  topicId: z.string().trim().min(1),
  topicName: z.string().trim().min(1),
  userExplanation: z.string().trim().min(10, "Please write at least a brief explanation."),
  studyContext: z.string().trim().optional().default(""),
  useDemo: z.boolean().optional().default(false)
});

export const FeynmanFeedbackSchema = z.object({
  clarityLevel: z.enum(["needs_work", "developing", "clear"]),
  missingConcepts: z.array(z.string().trim()).max(50).default([]),
  unclearParts: z.array(z.string().trim()).max(50).default([]),
  simplerExplanation: z.string().trim().min(1),
  reviewSuggestions: z.array(z.string().trim()).max(50).default([]),
  note: z.string().trim().default("AI-generated learning assistance, not a guaranteed measurement of understanding.")
});

export const AssessmentLevelEnum = z.enum(["task", "chapter", "module"]);
export const AssessmentStatusEnum = z.enum(["not_started", "in_progress", "completed"]);

export const AssessmentMcqQuestionSchema = McqQuestionSchema.and(
  z.object({
    unitId: z.string().trim().min(1).optional(),
    topicName: z.string().trim().min(1)
  })
);

export function createAssessmentQuestionSetSchema(minQuestions, maxQuestions) {
  return z.object({
    questions: z.array(McqQuestionSchema).min(minQuestions).max(maxQuestions)
  });
}

export const TriggerAssessmentsRequestSchema = z.object({
  planId: z.string().trim().min(1),
  completedTaskId: z.string().trim().min(1),
  plan: AIPlanOutputSchema.passthrough().optional(),
  constraints: GoalConstraintsSchema.optional()
});

export const GenerateAssessmentRequestSchema = z.object({
  planId: z.string().trim().min(1),
  level: AssessmentLevelEnum,
  unitId: z.string().trim().min(1),
  plan: AIPlanOutputSchema.passthrough().optional(),
  constraints: GoalConstraintsSchema.optional()
});

export const SubmitAssessmentAnswerSchema = z.object({
  questionId: z.string().trim().min(1),
  selectedOptionId: z.enum(["A", "B", "C", "D"])
});

export const CompleteAssessmentRequestSchema = z.object({
  planId: z.string().trim().optional(),
  reviewDate: z.string().trim().optional(),
  policyIntervals: z.array(z.coerce.number().int().min(1).max(180)).min(1).max(20).optional()
});

export const UpdateAssessmentPositionSchema = z.object({
  currentIndex: z.coerce.number().int().min(0)
});
