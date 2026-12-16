import { NavLink } from "react-router-dom";

const NAV_ITEMS = [
  { to: "/", label: "Overview" },
  { to: "/plans", label: "My Plans" },
  { to: "/memory", label: "Memory & Retention" },
  { to: "/progress", label: "Progress" },
  { to: "/settings", label: "Settings" }
];

export default function Layout({
  dueCount,
  theme = "bioforge",
  userEmail = null,
  onSignOut,
  onToggleTheme,
  onNewGoal,
  children
}) {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
              <path d="M3 12L8 3L13 12H3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
              <circle cx="8" cy="9" r="1.5" fill="#4F68A1" />
            </svg>
          </div>
          <div>
            <div className="brand-name">Prompt2Plan</div>
            <div className="brand-meta">Learning Workspace</div>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="Primary">
          {NAV_ITEMS.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
            >
              <span>{item.label}</span>
              {item.to === "/memory" && dueCount > 0 && (
                <span className="nav-count">{dueCount}</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-footer">
          <button type="button" className="btn-primary full-width" onClick={onNewGoal}>
            + New Goal
          </button>
          {onToggleTheme && (
            <button
              type="button"
              className="btn-secondary full-width mt-sm"
              onClick={onToggleTheme}
            >
              {theme === "light" ? "Graphite Theme" : "Light Theme"}
            </button>
          )}
          {userEmail && onSignOut && (
            <div className="mt-sm" style={{ paddingTop: 10, borderTop: "1px solid var(--border)" }}>
              <div className="muted small" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {userEmail}
              </div>
              <button
                type="button"
                className="btn-ghost full-width mt-sm"
                onClick={onSignOut}
              >
                Sign Out
              </button>
            </div>
          )}
        </div>
      </aside>

      <main className="main-content">{children}</main>
    </div>
  );
}
