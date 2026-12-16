import { z } from "zod";

const AnalyzedGoalOutputSchema = z.object({
  extracted: z.object({
    title: z.string().trim().optional().default(""),
    description: z.string().trim().optional().default(""),
    targetOutcome: z.string().trim().optional().default(""),
    deadlineDays: z.number().int().positive().nullable().optional().default(null),
    hoursPerDay: z.number().positive().nullable().optional().default(null),
    availableDaysPerWeek: z.number().int().min(1).max(7).nullable().optional().default(null),
    unavailableDays: z.array(z.string()).optional().default([]),
    preferredWindows: z.string().trim().optional().default(""),
    unavailableHours: z.string().trim().optional().default(""),
    breakPreferences: z.string().trim().optional().default(""),
    level: z.enum(["Beginner", "Intermediate", "Advanced"]).nullable().optional().default(null),
    existingKnowledge: z.string().trim().optional().default(""),
    restrictions: z.string().trim().optional().default("")
  }),
  missingFields: z.array(z.string()).default([])
});

/**
 * Deterministic fallback parser that extracts only explicitly stated constraints
 * without inventing missing values.
 */
export function parseGoalDeterministically(rawInput) {
  const text = String(rawInput || "").trim();
  const daysMatch = text.match(/(\d+)\s*(?:day|days)\b/i);
  const weeksMatch = text.match(/(\d+)\s*(?:week|weeks)\b/i);
  const monthsMatch = text.match(/(\d+)\s*(?:month|months)\b/i);

  let deadlineDays = null;
  if (daysMatch) deadlineDays = Number(daysMatch[1]);
  else if (weeksMatch) deadlineDays = Number(weeksMatch[1]) * 7;
  else if (monthsMatch) deadlineDays = Number(monthsMatch[1]) * 30;

  const hoursMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:hour|hours|hr|hrs)\s*(?:\/|\s*per\s*|\s*a\s*)?\s*(?:day|daily)?/i);
  const wordHours = /\btwo\s+hours?\b/i.test(text) ? 2
    : /\bone\s+hour\b/i.test(text) ? 1
    : /\bthree\s+hours?\b/i.test(text) ? 3
    : null;
  const hoursPerDay = hoursMatch ? Number(hoursMatch[1]) : wordHours;

  const knowledgeMatch = text.match(/(?:i\s+know|already\s+know|familiar\s+with|background\s+in)\s+([^.,;]+)/i);
  const existingKnowledge = knowledgeMatch ? knowledgeMatch[1].trim() : "";

  const unavailableDays = [];
  for (const day of ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]) {
    const rx = new RegExp(`(?:no\\s+study\\s+(?:on\\s+)?|off\\s+(?:on\\s+)?|unavailable\\s+(?:on\\s+)?)${day}s?`, "i");
    if (rx.test(text)) unavailableDays.push(day);
  }

  let level = null;
  if (/\bbeginner\b/i.test(text)) level = "Beginner";
  else if (/\bintermediate\b/i.test(text)) level = "Intermediate";
  else if (/\badvanced\b/i.test(text)) level = "Advanced";

  const title = text
    .replace(/^i\s+want\s+to\s+/i, "")
    .split(/[.,;]/)[0]
    .trim()
    .slice(0, 80);

  const extracted = {
    title: title || text.slice(0, 80),
    description: text,
    targetOutcome: "",
    deadlineDays,
    hoursPerDay,
    availableDaysPerWeek: unavailableDays.length > 0 ? Math.max(1, 7 - unavailableDays.length) : null,
    unavailableDays,
    preferredWindows: "",
    unavailableHours: "",
    breakPreferences: "",
    level,
    existingKnowledge,
    restrictions: unavailableDays.length ? `No study on ${unavailableDays.join(", ")}` : ""
  };

  const missingFields = [];
  if (!extracted.deadlineDays) missingFields.push("deadlineDays");
  if (!extracted.hoursPerDay) missingFields.push("hoursPerDay");
  if (!extracted.level) missingFields.push("level");

  return { extracted, missingFields };
}

export async function analyzeGoal({ rawInput, aiProvider, useDemo = false }) {
  if (useDemo || !aiProvider?.isConfigured()) {
    return {
      ...parseGoalDeterministically(rawInput),
      mode: "demo"
    };
  }

  const systemInstruction =
    "You extract explicit goal details and constraints from user text. Never invent missing numbers or facts; return null for unstated numeric/enum fields.";
  const userPrompt = `Analyze this user goal input and extract ONLY what is explicitly stated.

Input: "${rawInput}"

Return JSON matching:
{
  "extracted": {
    "title": "short goal title",
    "description": "original description",
    "targetOutcome": "explicit target outcome or empty string",
    "deadlineDays": number or null,
    "hoursPerDay": number or null,
    "availableDaysPerWeek": number (1-7) or null,
    "unavailableDays": ["Sunday", ...],
    "preferredWindows": "explicit preferred study window or empty string",
    "unavailableHours": "explicit unavailable hours or empty string",
    "breakPreferences": "explicit break preference or empty string",
    "level": "Beginner" | "Intermediate" | "Advanced" | null,
    "existingKnowledge": "explicit existing knowledge or empty string",
    "restrictions": "explicit restrictions or empty string"
  },
  "missingFields": ["list of essential missing fields among: deadlineDays, hoursPerDay, level"]
}`;

  const result = await aiProvider.generateStructuredJson({
    systemInstruction,
    userPrompt,
    schema: AnalyzedGoalOutputSchema,
    maxOutputTokens: 1024,
    temperature: 0.1
  });

  return { ...result, mode: "live" };
}
