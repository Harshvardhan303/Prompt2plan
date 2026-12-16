import { useEffect, useState } from "react";
import { supabase } from "../services/supabaseClient";

export default function AuthGate({ initialMode = "signin", onPasswordUpdated }) {
  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  function switchMode(nextMode) {
    setMode(nextMode);
    setError("");
    setMessage("");
  }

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
      } else if (mode === "forgot") {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email.trim(), {
          redirectTo: window.location.origin
        });
        if (resetErr) throw resetErr;
        setMessage("Password reset link sent. Check your email (and spam folder).");
      } else if (mode === "reset") {
        if (password !== confirmPassword) {
          throw new Error("Passwords do not match.");
        }
        const { error: updateErr } = await supabase.auth.updateUser({ password });
        if (updateErr) throw updateErr;
        setPassword("");
        setConfirmPassword("");
        onPasswordUpdated?.();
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

  const heading =
    mode === "signin"
      ? "Sign in"
      : mode === "signup"
      ? "Create account"
      : mode === "forgot"
      ? "Reset password"
      : "Set new password";

  const submitLabel = loading
    ? "Please wait..."
    : mode === "signin"
    ? "Sign In"
    : mode === "signup"
    ? "Create Account"
    : mode === "forgot"
    ? "Send Reset Link"
    : "Update Password";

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

        <h2>{heading}</h2>
        <p className="muted small">
          {mode === "forgot"
            ? "Enter your account email and we'll send a password reset link."
            : mode === "reset"
            ? "Enter a new password for your account."
            : "Access your learning roadmaps, completed tasks, and quiz history from any device."}
        </p>

        <form onSubmit={handleSubmit} className="page-stack mt">
          {mode !== "reset" && (
            <label>
              Email
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}

          {mode !== "forgot" && (
            <label>
              {mode === "reset" ? "New password" : "Password"}
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          )}

          {mode === "reset" && (
            <label>
              Confirm new password
              <input
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </label>
          )}

          {error && <div className="notice error">{error}</div>}
          {message && <div className="notice info">{message}</div>}

          <button type="submit" className="btn-primary full-width" disabled={loading}>
            {submitLabel}
          </button>
        </form>

        {mode !== "reset" && (
          <div className="mt" style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
            {mode === "signin" && (
              <button type="button" className="btn-ghost small" onClick={() => switchMode("forgot")}>
                Forgot password?
              </button>
            )}
            <button
              type="button"
              className="btn-ghost small"
              onClick={() => switchMode(mode === "signin" ? "signup" : "signin")}
            >
              {mode === "signin"
                ? "Need an account? Create one"
                : "Already have an account? Sign in"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
