import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createApp } from "../src/app.js";
import { JsonPlanStore } from "../src/services/store.js";

test("Protected routes reject missing/invalid Bearer token when Supabase Auth is enabled and allow valid user", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "p2p-auth-"));
  const store = new JsonPlanStore(path.join(tmpDir, "store.json"));

  const mockSupabaseClient = {
    auth: {
      getUser: async (token) => {
        if (token === "valid-jwt-token") {
          return { data: { user: { id: "user-uuid-123", email: "user@example.com" } }, error: null };
        }
        return { data: { user: null }, error: { message: "Invalid token" } };
      }
    }
  };

  const fakeProvider = {
    isConfigured: () => false,
    getInfo: () => ({ provider: "gemini", model: "gemini-3.5-flash-lite", configured: false })
  };

  const app = createApp({
    aiProvider: fakeProvider,
    supabaseClient: mockSupabaseClient,
    store
  });

  const srv = await new Promise(resolve => {
    const server = app.listen(0, "127.0.0.1", () => {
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

  try {
    // 1. /api/health is public
    const health = await fetch(`${srv.baseUrl}/api/health`).then(r => r.json());
    assert.equal(health.ok, true);
    assert.equal(health.supabaseConfigured, true);
    assert.equal(health.authRequired, true);

    // 2. Protected route without token -> 401
    const noAuth = await fetch(`${srv.baseUrl}/api/plans`);
    assert.equal(noAuth.status, 401);

    // 3. Protected route with invalid token -> 401
    const badAuth = await fetch(`${srv.baseUrl}/api/plans`, {
      headers: { Authorization: "Bearer wrong-token" }
    });
    assert.equal(badAuth.status, 401);

    // 4. Protected route with valid token -> 200
    const okAuth = await fetch(`${srv.baseUrl}/api/plans`, {
      headers: { Authorization: "Bearer valid-jwt-token" }
    });
    assert.equal(okAuth.status, 200);
    const data = await okAuth.json();
    assert.deepEqual(data.plans, []);
  } finally {
    await srv.close();
  }
});
