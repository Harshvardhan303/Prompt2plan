import { useState } from "react";
import { supabase } from "../services/supabaseClient";

export default function AuthGate() {
  const [mode, setMode] = useState("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    if (!supabase) return;
    setLoading(true);
    setError("");
    setMessage("");

    try {
      if (mode === "signup") {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password
        });
        if (signUpErr) throw signUpErr;
        if (!data.session) {
          setMessage("Account created. Check your email to confirm, then sign in.");
          setMode("signin");
        }
      } else {
        const { error: signInErr } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password
        });
        if (signInErr) throw signInErr;
      }
    } catch (err) {
      setError(err.message || "Authentication failed.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <div className="surface" style={{ width: "min(440px, 100%)" }}>
        <div className="sidebar-brand" style={{ padding: 0, marginBottom: 18 }}>
          <div className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M3 12L8 3L13 12H3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <circle cx="8" cy="9" r="1.5" fill="#4F68A1" />
            </svg>
          </div>
          <div>
            <div className="brand-name">Prompt2Plan</div>
            <div className="brand-meta">Sign in to sync plans across devices</div>
          </div>
        </div>

        <h2>{mode === "signin" ? "Sign in" : "Create account"}</h2>
        <p className="muted small">
          Access your learning roadmaps, completed tasks, and quiz history from any device.
        </p>

        <form onSubmit={handleSubmit} className="page-stack mt">
          <label>
            Email
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error && <div className="notice error">{error}</div>}
          {message && <div className="notice info">{message}</div>}

          <button type="submit" className="btn-primary full-width" disabled={loading}>
            {loading
              ? "Please wait..."
              : mode === "signin"
              ? "Sign In"
              : "Create Account"}
          </button>
        </form>

        <div className="mt" style={{ textAlign: "center" }}>
          <button
            type="button"
            className="btn-ghost small"
            onClick={() => {
              setMode(m => (m === "signin" ? "signup" : "signin"));
              setError("");
              setMessage("");
            }}
          >
            {mode === "signin"
              ? "Need an account? Create one"
              : "Already have an account? Sign in"}
          </button>
        </div>
      </div>
    </div>
  );
}
