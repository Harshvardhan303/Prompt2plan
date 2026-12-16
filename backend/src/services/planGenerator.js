import { AIPlanOutputSchema } from "../schemas/planSchemas.js";

function buildPlanPrompt(constraints) {
  const dailyMin = Math.round(constraints.hoursPerDay * 60);
  const targetChapters = Math.min(8, Math.max(3, Math.round(constraints.deadlineDays / 7) * 2));
  return `You are Prompt2Plan's curriculum architect.
Design a complete, realistic curriculum roadmap tailored strictly to the user's goal, proficiency, deadline, and daily study capacity.

USER CONSTRAINTS
- Goal Title: ${constraints.title}
- Description: ${constraints.description || constraints.title}
- Target Outcome: ${constraints.targetOutcome || "Build solid conceptual understanding and practical capability"}
- Deadline (days): ${constraints.deadlineDays}
- Available Hours/Day: ${constraints.hoursPerDay} (${dailyMin} minutes/day)
- Available Days/Week: ${constraints.availableDaysPerWeek}
- Unavailable Days: ${(constraints.unavailableDays || []).join(", ") || "None"}
- Skill Level: ${constraints.level}
- Existing Knowledge: ${constraints.existingKnowledge || "None stated"}

CURRICULUM DESIGN RULES
1. Follow the hierarchy: Subject -> Phases -> Modules -> Chapters -> Topics -> Subtopics -> Concepts & Examples -> Learning Tasks & Exercises.
2. Generate 2-3 learningPhases and ${targetChapters} focused Chapters (milestones) with 2-3 concrete tasks per chapter (around ${Math.min(20, targetChapters * 3)} tasks total across days 1..${constraints.deadlineDays}). Keep each field concise so JSON never truncates.
3. For EVERY Chapter (milestone), include:
   - id ("ch-1", "ch-2", ...), phase ("Phase 1: ..."), module ("Module 1: ..."), name ("Chapter 1: ..."), description, weekNumber
   - learningObjectives (2 concise outcomes), prerequisites (1-2 items), expectedOutcome (1 sentence)
   - topics (2-3 topic names)
   - topicOutlines: each topic with 2-4 subtopics, 2-3 important concepts, and 1 concise concrete example (for programming include code/algorithm/complexity notes; for non-programming include real-world case/example)
   - exercises (2-3 concrete practical exercises)
4. For EVERY Task, include:
   - id ("task-001", ...), title, description, dayIndex (1..${constraints.deadlineDays}), durationMinutes (25-90, total/day <= ${dailyMin}), priority, difficulty, category ("learning"|"practice"|"review"|"project"), prerequisiteIds, 1-2 instructions, practiceActivity, deliverable, 1-2 successCriteria, topics, subtopics, status ("pending").
5. Include planSummary explaining: whatYouWillLearn, whatYouWillPractise, whatYouWillBeAbleToDo.
6. Never insert unrelated topics (e.g. no Java topics for non-Java goals). Match "${constraints.level}" and respect existing knowledge "${constraints.existingKnowledge || "none"}".
7. Return ONLY valid JSON matching:
{
  "title": "short plan title",
  "subject": "subject domain",
  "summary": "one concise sentence",
  "durationDays": ${constraints.deadlineDays},
  "dailyMinutes": ${dailyMin},
  "learningPhases": ["Phase 1: ...", "Phase 2: ..."],
  "planSummary": {
    "whatYouWillLearn": "clear summary of phases and concepts",
    "whatYouWillPractise": "clear summary of hands-on exercises",
    "whatYouWillBeAbleToDo": "clear summary of target competencies"
  },
  "milestones": [
    {
      "id": "ch-1",
      "phase": "Phase 1: ...",
      "module": "Module 1: ...",
      "name": "Chapter 1: ...",
      "description": "what this chapter covers",
      "weekNumber": 1,
      "learningObjectives": ["Objective 1", "Objective 2"],
      "prerequisites": ["None" ],
      "topics": ["Topic A"],
      "topicOutlines": [
        {
          "topic": "Topic A",
          "subtopics": ["Subtopic A1", "Subtopic A2"],
          "concepts": ["Core concept 1", "Core concept 2"],
          "example": "Concrete code or applied example"
        }
      ],
      "exercises": ["Exercise 1", "Exercise 2"],
      "expectedOutcome": "What the learner can do after finishing this chapter",
      "tasks": [
        {
          "id": "task-001",
          "title": "specific action",
          "description": "concise description",
          "dayIndex": 1,
          "durationMinutes": 45,
          "priority": "high",
          "difficulty": "beginner",
          "category": "learning",
          "prerequisiteIds": [],
          "instructions": ["Step 1", "Step 2"],
          "practiceActivity": "specific exercise",
          "deliverable": "concrete output",
          "successCriteria": ["criterion 1"],
          "topics": ["Topic A"],
          "subtopics": ["Subtopic A1", "Subtopic A2"],
          "status": "pending"
        }
      ]
    }
  ]
}`;
}

export function computePlanMetrics(plan, constraints = {}) {
  const milestones = plan?.milestones || [];
  const allTasks = milestones.flatMap(m => m.tasks || []);
  const phases = new Set(milestones.map(m => m.phase || "Phase 1").filter(Boolean));
  const modules = new Set(milestones.map(m => m.module || m.name).filter(Boolean));

  const topicSet = new Set();
  const subtopicSet = new Set();
  let totalExercises = 0;

  for (const m of milestones) {
    for (const t of m.topics || []) topicSet.add(t);
    for (const o of m.topicOutlines || []) {
      if (o.topic) topicSet.add(o.topic);
      for (const s of o.subtopics || []) subtopicSet.add(s);
    }
    totalExercises += (m.exercises || []).length;
    for (const t of m.tasks || []) {
      for (const tp of t.topics || []) topicSet.add(tp);
      for (const st of t.subtopics || []) subtopicSet.add(st);
    }
  }

  const totalEstimatedMinutes = allTasks.reduce((s, t) => s + Number(t.durationMinutes || 0), 0);
  const deadlineDays = Number(constraints.deadlineDays || plan?.durationDays || 14);
  const daysPerWeek = Number(constraints.availableDaysPerWeek || 7);
  const dailyMinutes = Number(
    plan?.dailyMinutes || Math.round(Number(constraints.hoursPerDay || 2) * 60)
  );
  const availableDays = Math.max(1, Math.round((deadlineDays * daysPerWeek) / 7));
  const availableCapacityMinutes = availableDays * dailyMinutes;

  return {
    totalPhases: Math.max(phases.size, (plan?.learningPhases || []).length),
    totalModules: modules.size,
    totalChapters: milestones.length,
    totalTopics: topicSet.size,
    totalSubtopics: subtopicSet.size,
    totalExercises,
    totalTasks: allTasks.length,
    totalEstimatedMinutes,
    totalEstimatedHours: Number((totalEstimatedMinutes / 60).toFixed(1)),
    availableCapacityMinutes,
    availableCapacityHours: Number((availableCapacityMinutes / 60).toFixed(1)),
    remainingCapacityMinutes: Math.max(0, availableCapacityMinutes - totalEstimatedMinutes),
    deadlineDays
  };
}

export function generateDemoPlan(constraints) {
  const dailyMinutes = Math.max(30, Math.round(Number(constraints.hoursPerDay || 2) * 60));
  const days = Math.max(3, Number(constraints.deadlineDays || 14));
  const goal = constraints.title;
  const isJavaDsa = /java.*dsa|dsa.*java|data structure/i.test(goal);

  const taskDuration = Math.min(60, Math.max(25, Math.floor(dailyMinutes * 0.75)));

  if (isJavaDsa) {
    const templateTasks = [
      {
        id: "task-001",
        title: "Java Time & Space Complexity (Big-O)",
        description: "Analyze loop complexity, recursion depth, and memory trade-offs.",
        dayIndex: 1,
        durationMinutes: Math.min(taskDuration, 45),
        priority: "high",
        difficulty: "beginner",
        category: "learning",
        prerequisiteIds: [],
        instructions: [
          "Study O(1), O(log n), O(n), O(n log n), and O(n^2) growth rates.",
          "Trace nested loops and binary halving loops."
        ],
        practiceActivity: "Determine Big-O time and space complexity for 6 Java code snippets.",
        deliverable: "Annotated complexity notes",
        successCriteria: ["Correctly classify 5 of 6 snippets without notes"],
        topics: ["Big-O Notation", "Time Complexity"],
        status: "pending"
      },
      {
        id: "task-002",
        title: "Two Pointers & Sliding Window Patterns",
        description: "Optimize brute-force O(n^2) array/string scans to O(n).",
        dayIndex: 2,
        durationMinutes: Math.min(taskDuration, 60),
        priority: "high",
        difficulty: "beginner",
        category: "practice",
        prerequisiteIds: ["task-001"],
        instructions: [
          "Compare fixed-size vs variable-size sliding windows.",
          "Trace left/right pointer invariants on sorted arrays."
        ],
        practiceActivity: "Solve Maximum Subarray Sum of size K and Two Sum II in Java.",
        deliverable: "Working Java solutions",
        successCriteria: ["Pass sample and edge test cases in O(n) time"],
        topics: ["Two Pointers", "Sliding Window"],
        status: "pending"
      },
      {
        id: "task-003",
        title: "Introduction to Java HashMap & Hashing",
        description: "Understand key-value storage, hashCode/equals, and O(1) average lookup.",
        dayIndex: 3,
        durationMinutes: Math.min(taskDuration, 50),
        priority: "high",
        difficulty: "beginner",
        category: "learning",
        prerequisiteIds: ["task-002"],
        instructions: [
          "Review how buckets, hash collisions, and load factor work.",
          "Practice getOrDefault, putIfAbsent, and frequency counting."
        ],
        practiceActivity: "Implement a frequency map and solve Valid Anagram & Two Sum.",
        deliverable: "Working Java HashMap examples",
        successCriteria: ["Explain HashMap vs HashSet", "Solve Two Sum in O(n)"],
        topics: ["Java HashMap", "Hashing"],
        status: "pending"
      },
      {
        id: "task-004",
        title: "Binary Search & Search Space Reduction",
        description: "Apply binary search on sorted arrays and monotonic answer spaces.",
        dayIndex: 4,
        durationMinutes: Math.min(taskDuration, 60),
        priority: "high",
        difficulty: "intermediate",
        category: "learning",
        prerequisiteIds: ["task-001"],
        instructions: [
          "Write overflow-safe mid calculation: low + (high - low) / 2.",
          "Distinguish lower bound vs upper bound loop conditions."
        ],
        practiceActivity: "Implement iterative binary search and Search in Rotated Sorted Array.",
        deliverable: "Tested BinarySearch.java",
        successCriteria: ["Implement binary search from memory without infinite loops"],
        topics: ["Binary Search"],
        status: "pending"
      },
      {
        id: "task-005",
        title: "Singly Linked Lists & Pointer Manipulation",
        description: "Master node references, reversal, and fast/slow cycle detection.",
        dayIndex: 5,
        durationMinutes: Math.min(taskDuration, 60),
        priority: "medium",
        difficulty: "intermediate",
        category: "practice",
        prerequisiteIds: ["task-002"],
        instructions: [
          "Draw pointer updates before coding insert, delete, and reverse.",
          "Implement Floyd's Tortoise and Hare cycle detection."
        ],
        practiceActivity: "Implement Reverse Linked List and Detect Cycle in Java.",
        deliverable: "LinkedList.java with unit checks",
        successCriteria: ["Reverse a list in-place in O(1) extra space"],
        topics: ["Linked Lists"],
        status: "pending"
      },
      {
        id: "task-006",
        title: "Week 1 Consolidation & Mixed Review",
        description: "Consolidate arrays, HashMap, binary search, and linked lists.",
        dayIndex: 6,
        durationMinutes: Math.min(taskDuration, 45),
        priority: "medium",
        difficulty: "beginner",
        category: "review",
        prerequisiteIds: ["task-003", "task-004", "task-005"],
        instructions: [
          "Review notes from days 1-5.",
          "Attempt 3 mixed problems without hints."
        ],
        practiceActivity: "Solve 3 timed mixed problems covering HashMap, Two Pointers, and Binary Search.",
        deliverable: "Review log with mistake summary",
        successCriteria: ["Solve at least 2 of 3 problems cleanly"],
        topics: ["Java HashMap", "Two Pointers", "Binary Search"],
        status: "pending"
      }
    ];

    return {
      title: `Demo Plan: ${goal}`,
      subject: "Java & Data Structures",
      summary: "Structured Java DSA demo roadmap with phases, modules, chapters, exercises, and review checkpoints.",
      durationDays: days,
      dailyMinutes,
      learningPhases: [
        "Phase 1: Complexity & Linear Patterns",
        "Phase 2: Hashing, Binary Search & Linked Structures"
      ],
      planSummary: {
        whatYouWillLearn: "Asymptotic complexity analysis, two-pointer scans, hashing with HashMap, binary search, and linked lists.",
        whatYouWillPractise: "Hands-on Java coding exercises, dry runs, and complexity comparisons.",
        whatYouWillBeAbleToDo: "Implement and analyze core linear and hashing data structures in Java."
      },
      milestones: [
        {
          id: "ms-1",
          phase: "Phase 1: Complexity & Linear Patterns",
          module: "Module 1: Complexity & Linear Patterns",
          name: "Chapter 1: Foundations & Linear Structures",
          description: "Build algorithmic intuition with Big-O, Two Pointers, and Sliding Window.",
          weekNumber: 1,
          learningObjectives: [
            "Classify time and space complexity using Big-O notation",
            "Convert nested O(n^2) scans into O(n) two-pointer and sliding-window solutions"
          ],
          prerequisites: ["Basic Java loops and arrays"],
          topics: ["Big-O Notation", "Two Pointers", "Sliding Window"],
          topicOutlines: [
            {
              topic: "Big-O Notation",
              subtopics: ["Time growth rates", "Loop & recursion tracing", "Space trade-offs"],
              concepts: ["Worst-case bound", "Logarithmic halving", "Auxiliary space"],
              example: "Binary halving (i /= 2) runs in O(log n) while nested scans run in O(n^2)."
            },
            {
              topic: "Two Pointers & Sliding Window",
              subtopics: ["Sorted array pointers", "Fixed-size windows", "Variable-size windows"],
              concepts: ["Monotonic window expansion", "In-place swap"],
              example: "Track left/right pointers on a sorted array to find Two Sum in O(n) time, O(1) space."
            }
          ],
          exercises: [
            "Determine Big-O complexity for 6 Java snippets",
            "Solve Maximum Subarray Sum of size K",
            "Solve Two Sum II using two pointers"
          ],
          expectedOutcome: "Analyze loop complexity accurately and apply two-pointer scans on arrays.",
          tasks: templateTasks.slice(0, 2)
        },
        {
          id: "ms-2",
          phase: "Phase 2: Hashing, Binary Search & Linked Structures",
          module: "Module 2: Hashing, Search & Linked Lists",
          name: "Chapter 2: Core Lookup & Pointer Structures",
          description: "Master HashMap, Binary Search, Linked Lists, and mixed consolidation.",
          weekNumber: 2,
          learningObjectives: [
            "Use HashMap for O(1) average lookup and frequency counting",
            "Implement overflow-safe binary search and in-place linked-list reversal"
          ],
          prerequisites: ["Big-O Notation", "Array traversal"],
          topics: ["Java HashMap", "Binary Search", "Linked Lists"],
          topicOutlines: [
            {
              topic: "Java HashMap",
              subtopics: ["Buckets & collisions", "hashCode and equals", "Frequency counting"],
              concepts: ["Load factor", "Collision resolution", "Amortized O(1) lookup"],
              example: "map.put(c, map.getOrDefault(c, 0) + 1) counts character frequencies in O(n)."
            },
            {
              topic: "Binary Search",
              subtopics: ["Overflow-safe mid", "Lower/upper bounds", "Rotated arrays"],
              concepts: ["Monotonic predicate", "Search-space halving"],
              example: "int mid = low + (high - low) / 2 avoids 32-bit integer overflow."
            },
            {
              topic: "Linked Lists",
              subtopics: ["Node references", "In-place reversal", "Fast/slow cycle detection"],
              concepts: ["Dummy head node", "Floyd's cycle algorithm"],
              example: "Maintain prev, curr, next pointers to reverse a singly linked list in O(1) extra space."
            }
          ],
          exercises: [
            "Solve Valid Anagram and Two Sum using HashMap",
            "Implement iterative Binary Search from memory",
            "Implement Reverse Linked List and Cycle Detection"
          ],
          expectedOutcome: "Apply hashing, binary search, and pointer manipulation to standard interview problems.",
          tasks: templateTasks.slice(2)
        }
      ]
    };
  }

  const totalTasks = Math.min(Math.max(4, Math.floor(days * 0.7)), 12);
  const generatedTasks = Array.from({ length: totalTasks }, (_, i) => {
    const id = `task-${String(i + 1).padStart(3, "0")}`;
    const cat = i % 3 === 0 ? "learning" : i % 3 === 1 ? "practice" : "review";
    return {
      id,
      title:
        cat === "learning"
          ? `Core Concepts Part ${Math.floor(i / 3) + 1}: ${goal}`
          : cat === "practice"
          ? `Applied Practice ${Math.floor(i / 3) + 1}: ${goal}`
          : `Consolidation Review ${Math.floor(i / 3) + 1}`,
      description: `Structured ${cat} session aligned with ${goal}.`,
      dayIndex: i + 1,
      durationMinutes: taskDuration,
      priority: i < 2 ? "high" : "medium",
      difficulty: String(constraints.level || "beginner").toLowerCase(),
      category: cat,
      prerequisiteIds: i > 0 ? [`task-${String(i).padStart(3, "0")}`] : [],
      instructions: [
        `Focus on the key principles of ${goal} for this stage.`,
        "Write concise summary notes in your own words."
      ],
      practiceActivity: `Complete a hands-on exercise applying stage ${Math.floor(i / 3) + 1} of ${goal}.`,
      deliverable: `Completed notes and exercise output for task ${i + 1}`,
      successCriteria: ["Explain the core concept without notes", "Verify exercise output"],
      topics: [`${goal} - Stage ${Math.floor(i / 3) + 1}`],
      status: "pending"
    };
  });

  const mid = Math.ceil(generatedTasks.length / 2);
  return {
    title: `Demo Plan: ${goal}`,
    subject: goal,
    summary: "Demo learning plan with phases, chapters, exercises, deliverables, and review checkpoints.",
    durationDays: days,
    dailyMinutes,
    learningPhases: ["Phase 1: Foundations", "Phase 2: Applied Practice & Review"],
    planSummary: {
      whatYouWillLearn: `Foundational concepts and structured procedures for ${goal}.`,
      whatYouWillPractise: `Guided exercises and applied problem-solving tasks in ${goal}.`,
      whatYouWillBeAbleToDo: `Apply ${goal} independently and verify your own work.`
    },
    milestones: [
      {
        id: "ms-1",
        phase: "Phase 1: Foundations",
        module: "Module 1: Foundations",
        name: "Chapter 1: Core Foundations",
        description: `Build foundational understanding for ${goal}.`,
        weekNumber: 1,
        learningObjectives: [`Understand core principles of ${goal}`, "Complete guided introductory exercises"],
        prerequisites: [constraints.existingKnowledge || "None"],
        topics: ["Core Principles", "Foundational Practice"],
        topicOutlines: [
          {
            topic: "Core Principles",
            subtopics: ["Key terminology", "Mental models", "Basic rules"],
            concepts: ["Foundational definitions", "Core workflow"],
            example: `Walk through a minimal end-to-end example of ${goal}.`
          },
          {
            topic: "Foundational Practice",
            subtopics: ["Guided examples", "Common pitfalls"],
            concepts: ["Verification steps", "Common errors"],
            example: `Check boundary conditions on an introductory ${goal} task.`
          }
        ],
        exercises: [`Complete foundational drills for ${goal}`],
        expectedOutcome: `Explain and apply core principles of ${goal}.`,
        tasks: generatedTasks.slice(0, mid)
      },
      {
        id: "ms-2",
        phase: "Phase 2: Applied Practice & Review",
        module: "Module 2: Application & Review",
        name: "Chapter 2: Applied Mastery",
        description: `Apply and consolidate skills for ${goal}.`,
        weekNumber: 2,
        learningObjectives: [`Apply ${goal} to realistic scenarios`, "Consolidate weak areas"],
        prerequisites: ["Chapter 1: Core Foundations"],
        topics: ["Applied Practice", "Consolidation Review"],
        topicOutlines: [
          {
            topic: "Applied Practice",
            subtopics: ["Hands-on exercises", "Edge-case testing"],
            concepts: ["Practical trade-offs", "Quality checks"],
            example: `Build a small applied artifact demonstrating ${goal}.`
          },
          {
            topic: "Consolidation Review",
            subtopics: ["Mixed review", "Deliverable check"],
            concepts: ["Self-assessment", "Gap analysis"],
            example: `Review notes and verify deliverables for ${goal}.`
          }
        ],
        exercises: [`Complete an applied mini-project for ${goal}`],
        expectedOutcome: `Deliver and review practical work in ${goal}.`,
        tasks: generatedTasks.slice(mid)
      }
    ]
  };
}

export async function generateRawPlan({ constraints, aiProvider, useDemo = false }) {
  if (useDemo || !aiProvider?.isConfigured()) {
    return {
      plan: generateDemoPlan(constraints),
      mode: "demo"
    };
  }

  const systemInstruction =
    "You are Prompt2Plan, an expert curriculum and execution planner. Output ONLY valid JSON matching the requested schema.";
  const userPrompt = buildPlanPrompt(constraints);

  const plan = await aiProvider.generateStructuredJson({
    systemInstruction,
    userPrompt,
    schema: AIPlanOutputSchema,
    maxOutputTokens: 8192,
    temperature: 0.2,
    maxRetries: 1
  });

  return { plan, mode: "live" };
}
