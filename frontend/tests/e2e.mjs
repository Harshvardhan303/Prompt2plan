import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createApp } from "../../backend/src/app.js";
import { JsonPlanStore } from "../../backend/src/services/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const distDir = path.join(frontendRoot, "dist");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

function startStaticDistServer(rootDir) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(path.join(rootDir, "index.html"))) {
      reject(new Error("frontend/dist/index.html not found. Run 'npm run build' first."));
      return;
    }
    const server = http.createServer((req, res) => {
      const urlPath = new URL(req.url, "http://127.0.0.1").pathname;
      const safeRel = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
      let filePath = path.join(rootDir, safeRel === "/" ? "index.html" : safeRel);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(rootDir, "index.html");
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise(done => {
            server.closeAllConnections?.();
            server.close(() => done());
          })
      });
    });
  });
}

function findBrowserExecutable() {
  const candidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium"
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error("No Chrome/Edge executable found for Playwright E2E test.");
}

// Unused waitForServer removed — startStaticDistServer resolves once listening.

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-e2e-"));
const store = new JsonPlanStore(path.join(tmpDir, "store.json"));
const mockSupabaseClient = {
  auth: {
    getUser: async (token) =>
      token === "e2e-jwt-token"
        ? { data: { user: { id: "e2e-user-1", email: "e2e@example.com" } }, error: null }
        : { data: { user: null }, error: { message: "Invalid" } }
  }
};

const app = createApp({
  aiProvider: {
    isConfigured: () => true,
    getInfo: () => ({ provider: "gemini", model: "e2e-mock", configured: true }),
    generateStructuredJson: async ({ userPrompt }) => {
      if (String(userPrompt || "").includes("questions")) {
        return {
          questions: [
            {
              id: "q1",
              topicName: "Core Concepts",
              question: "Which approach best reinforces long-term retention?",
              options: [
                { id: "A", text: "Active recall and spaced repetition" },
                { id: "B", text: "Passive re-reading only" },
                { id: "C", text: "Skipping practice" },
                { id: "D", text: "Cramming once" }
              ],
              correctOptionId: "A",
              hint: "Think about retrieval practice.",
              explanation: "Active recall strengthens memory retrieval pathways.",
              difficulty: "beginner"
            },
            {
              id: "q2",
              topicName: "Core Concepts",
              question: "Why separate AI curriculum generation from deterministic scheduling?",
              options: [
                { id: "A", text: "To enforce hard daily time and prerequisite constraints" },
                { id: "B", text: "To ignore deadlines" },
                { id: "C", text: "To remove all tasks" },
                { id: "D", text: "To disable persistence" }
              ],
              correctOptionId: "A",
              hint: "Consider constraint guarantees.",
              explanation: "Deterministic scheduling guarantees daily capacity and dependencies.",
              difficulty: "beginner"
            },
            {
              id: "q3",
              topicName: "Core Concepts",
              question: "What happens when a task is completed?",
              options: [
                { id: "A", text: "It unlocks eligible assessments without forcing interruption" },
                { id: "B", text: "It deletes the plan" },
                { id: "C", text: "It signs out the user" },
                { id: "D", text: "It clears progress" }
              ],
              correctOptionId: "A",
              hint: "User stays in control.",
              explanation: "Prompt2Plan offers Take Test Now or Do This Later.",
              difficulty: "beginner"
            }
          ]
        };
      }
      const titleMatch = String(userPrompt || "").match(/Goal Title:\s*(.+)/);
      const goalTitle = titleMatch ? titleMatch[1].trim() : "E2E Learning Plan";
      return {
        title: goalTitle,
        subject: "Software Engineering",
        summary: "Structured E2E test curriculum.",
        durationDays: 5,
        dailyMinutes: 60,
        learningPhases: ["Phase 1: Foundations"],
        planSummary: {
          whatYouWillLearn: "Core concepts",
          whatYouWillPractise: "Hands-on exercises",
          whatYouWillBeAbleToDo: "Apply concepts"
        },
        milestones: [
          {
            id: "m1",
            phase: "Phase 1",
            module: "Module 1",
            name: "Chapter 1: Foundations",
            description: "Foundational concepts",
            weekNumber: 1,
            learningObjectives: ["Understand core concepts"],
            prerequisites: [],
            topics: ["Core Concepts"],
            topicOutlines: [],
            exercises: ["Practice problem"],
            expectedOutcome: "Master foundations",
            tasks: [
              {
                id: "task-e2e-1",
                title: "Learn Core Concepts",
                description: "Study active recall and spaced repetition.",
                dayIndex: 1,
                durationMinutes: 30,
                priority: "high",
                difficulty: "beginner",
                category: "learning",
                prerequisiteIds: [],
                instructions: ["Read core guide", "Summarize key points"],
                practiceActivity: "Write 3 key takeaways",
                deliverable: "Summary note",
                successCriteria: ["Explain active recall"],
                topics: ["Core Concepts"],
                subtopics: ["Active Recall"],
                status: "pending"
              },
              {
                id: "task-e2e-2",
                title: "Practice Core Concepts",
                description: "Apply concepts in a short exercise.",
                dayIndex: 2,
                durationMinutes: 30,
                priority: "medium",
                difficulty: "beginner",
                category: "practice",
                prerequisiteIds: ["task-e2e-1"],
                instructions: ["Complete exercise"],
                practiceActivity: "Solve 2 exercises",
                deliverable: "Solution",
                successCriteria: ["Pass check"],
                topics: ["Core Concepts"],
                subtopics: ["Practice"],
                status: "pending"
              }
            ]
          }
        ]
      };
    }
  },
  supabaseClient: mockSupabaseClient,
  store
});

const apiServer = await new Promise(resolve => {
  const s = app.listen(0, "127.0.0.1", () => {
    const { port } = s.address();
    resolve({
      baseUrl: `http://127.0.0.1:${port}`,
      close: () =>
        new Promise(done => {
          s.closeAllConnections?.();
          s.close(() => done());
        })
    });
  });
});

const staticServer = await startStaticDistServer(distDir);

let browser = null;
try {
  const previewUrl = staticServer.baseUrl;

  browser = await chromium.launch({
    executablePath: findBrowserExecutable(),
    headless: true
  });
  const context = await browser.newContext();
  const page = await context.newPage();

  // Stub Supabase Auth endpoints so AuthGate signs in cleanly without network calls
  let signedIn = false;
  await page.route("**/auth/v1/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/token")) {
      signedIn = true;
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          access_token: "e2e-jwt-token",
          token_type: "bearer",
          expires_in: 3600,
          refresh_token: "e2e-refresh",
          user: { id: "e2e-user-1", email: "e2e@example.com", aud: "authenticated", role: "authenticated" }
        })
      });
    }
    if (url.includes("/user")) {
      return route.fulfill({
        status: signedIn ? 200 : 401,
        contentType: "application/json",
        body: JSON.stringify(
          signedIn
            ? { id: "e2e-user-1", email: "e2e@example.com", aud: "authenticated", role: "authenticated" }
            : { message: "Not signed in" }
        )
      });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: "{}" });
  });

  // Forward /api/** requests from preview to the local test Express server
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const targetUrl = `${apiServer.baseUrl}${u.pathname}${u.search}`;
    const headers = { ...req.headers() };
    delete headers.host;
    delete headers["content-length"];
    const res = await fetch(targetUrl, {
      method: req.method(),
      headers,
      body: req.postDataBuffer() || undefined
    });
    const body = Buffer.from(await res.arrayBuffer());
    const resHeaders = {};
    res.headers.forEach((v, k) => {
      resHeaders[k] = v;
    });
    return route.fulfill({ status: res.status, headers: resHeaders, body });
  });

  // 1. Login
  await page.goto(previewUrl, { waitUntil: "networkidle" });
  await page.fill('input[type="email"]', "e2e@example.com");
  await page.fill('input[type="password"]', "TestPassword123!");
  await page.click('button:has-text("Sign In")');
  await page.waitForSelector('button:has-text("New Goal")');

  // 2. New goal creation (Goal 1)
  await page.click('button:has-text("New Goal")');
  await page.getByLabel("Goal Title *").fill("E2E Goal One");
  await page.click('button:has-text("Generate Plan")');
  await page.waitForSelector('text=E2E Goal One');

  // 3. Plan retrieval after page refresh
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector('text=E2E Goal One');

  // 4. Task completion & 5. Do This Later
  await page.click('a:has-text("Plans")');
  await page.waitForSelector('input[type="checkbox"]');
  const firstCheckbox = page.locator('input[type="checkbox"]').first();
  await firstCheckbox.click();
  await page.waitForSelector('button:has-text("Do This Later")');
  await page.click('button:has-text("Do This Later")');

  // 6. Create another goal while assessment is pending
  await page.click('button:has-text("New Goal")');
  await page.getByLabel("Goal Title *").fill("E2E Goal Two");
  await page.click('button:has-text("Generate Plan")');
  await page.waitForSelector('text=E2E Goal Two');

  // 7. Switch back to Goal One and resume pending assessment
  await page.click('a:has-text("Plans")');
  await page.click('button:has-text("E2E Goal One")');
  await page.waitForSelector('button:has-text("Take Assessment"), button:has-text("Resume Assessment")');
  await page.locator('button:has-text("Take Assessment"), button:has-text("Resume Assessment")').first().click();
  await page.waitForSelector('text=Active recall and spaced repetition');

  // 8. Progress persistence
  await page.keyboard.press("Escape");
  await page.click('a:has-text("Progress")');
  await page.waitForSelector("text=Progress");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForSelector("text=Progress");

  console.log("FRONTEND_E2E_SMOKE_PASSED");
} finally {
  if (browser) await browser.close();
  await staticServer.close();
  await apiServer.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
