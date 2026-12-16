import { createClient } from "@supabase/supabase-js";

export function createSupabaseAdminClient() {
  const url = process.env.SUPABASE_URL || "";
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });
}

/**
 * Verifies Supabase JWT on protected API routes when Supabase is configured.
 * Falls back to local single-user mode when Supabase env vars are not set.
 */
export function createAuthMiddleware({ supabaseClient = null, required = Boolean(supabaseClient) } = {}) {
  return async function requireAuth(req, res, next) {
    if (!required || !supabaseClient) {
      req.user = { id: "local-user" };
      req.userId = "local-user";
      return next();
    }

    const authHeader = String(req.headers.authorization || "");
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) {
      return res.status(401).json({
        error: "Authentication required. Missing Bearer token.",
        code: "UNAUTHORIZED"
      });
    }

    try {
      const { data, error } = await supabaseClient.auth.getUser(match[1]);
      if (error || !data?.user) {
        return res.status(401).json({
          error: "Invalid or expired session token.",
          code: "UNAUTHORIZED"
        });
      }
      req.user = data.user;
      req.userId = data.user.id;
      return next();
    } catch {
      return res.status(401).json({
        error: "Authentication verification failed.",
        code: "UNAUTHORIZED"
      });
    }
  };
}
