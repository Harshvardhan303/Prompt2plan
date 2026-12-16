import { GoogleGenAI } from "@google/genai";

export class AIProviderError extends Error {
  constructor(message, { code = "AI_ERROR", status = 502, retryable = false } = {}) {
    super(message);
    this.name = "AIProviderError";
    this.code = code;
    this.status = status;
    this.retryable = retryable;
  }
}

export function extractJson(content) {
  const cleaned = String(content || "")
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  if (!cleaned) {
    throw new AIProviderError("The AI provider returned an empty response.", {
      code: "EMPTY_RESPONSE",
      status: 502,
      retryable: true
    });
  }

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // Fall through to truncated/malformed error
      }
    }
    throw new AIProviderError("The AI provider returned malformed or truncated JSON.", {
      code: "MALFORMED_JSON",
      status: 502,
      retryable: true
    });
  }
}

function classifyProviderError(err) {
  if (err instanceof AIProviderError) return err;
  const msg = String(err?.message || err || "Unknown AI provider error");
  const status = Number(err?.status || err?.statusCode || 0);

  if (status === 401 || status === 403 || /api key|unauthorized|permission/i.test(msg)) {
    return new AIProviderError("Gemini API authentication failed. Verify GEMINI_API_KEY.", {
      code: "INVALID_API_KEY",
      status: 401,
      retryable: false
    });
  }
  if (status === 404 || /not found|model.*not/i.test(msg)) {
    return new AIProviderError("Configured Gemini model was not found or is not accessible.", {
      code: "MODEL_NOT_FOUND",
      status: 404,
      retryable: false
    });
  }
  if (status === 429 || /rate limit|quota|resource_exhausted/i.test(msg)) {
    return new AIProviderError("Gemini API rate limit or quota exceeded. Please try again shortly.", {
      code: "RATE_LIMIT",
      status: 429,
      retryable: true
    });
  }
  if (/fetch|network|econnrefused|enotfound|etimedout/i.test(msg)) {
    return new AIProviderError("Network error while reaching Gemini API.", {
      code: "NETWORK_ERROR",
      status: 503,
      retryable: true
    });
  }
  return new AIProviderError(`Gemini provider request failed: ${msg}`, {
    code: "PROVIDER_ERROR",
    status: 502,
    retryable: false
  });
}

/**
 * Provider-agnostic AI interface so additional providers (e.g., Grok)
 * can be swapped in without changing application services.
 */
export class GeminiProvider {
  constructor({ apiKey, model } = {}) {
    this.apiKey = apiKey || process.env.GEMINI_API_KEY || "";
    this.model = model || process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
    this.client = this.apiKey ? new GoogleGenAI({ apiKey: this.apiKey }) : null;
  }

  isConfigured() {
    return Boolean(this.client);
  }

  getInfo() {
    return {
      provider: "gemini",
      model: this.model,
      configured: this.isConfigured()
    };
  }

  async generateStructuredJson({
    systemInstruction,
    userPrompt,
    schema,
    maxOutputTokens = 4096,
    temperature = 0.2,
    maxRetries = 1
  }) {
    if (!this.client) {
      throw new AIProviderError("GEMINI_API_KEY is not configured on the backend.", {
        code: "MISSING_API_KEY",
        status: 503,
        retryable: false
      });
    }

    let lastError = null;
    let prompt = userPrompt;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const response = await this.client.models.generateContent({
          model: this.model,
          contents: prompt,
          config: {
            systemInstruction,
            temperature,
            maxOutputTokens,
            responseMimeType: "application/json"
          }
        });

        const rawText = response?.text ?? response?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
        const parsed = extractJson(rawText);

        if (schema) {
          const validated = schema.safeParse(parsed);
          if (!validated.success) {
            const issues = validated.error.issues
              .slice(0, 4)
              .map(i => `${i.path.join(".")}: ${i.message}`)
              .join("; ");
            throw new AIProviderError(`AI response failed schema validation: ${issues}`, {
              code: "SCHEMA_VALIDATION_FAILED",
              status: 422,
              retryable: true
            });
          }
          return validated.data;
        }
        return parsed;
      } catch (err) {
        lastError = classifyProviderError(err);
        if (!lastError.retryable || attempt === maxRetries) {
          throw lastError;
        }
        prompt = `${userPrompt}\n\nIMPORTANT: Your previous response could not be parsed or validated (${lastError.message}). Return ONLY valid JSON matching the exact schema without truncation.`;
      }
    }

    throw lastError;
  }
}

export function createAIProvider() {
  return new GeminiProvider();
}
