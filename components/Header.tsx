"use client";

import Link from "next/link";
import { useAuth } from "./AuthContext";

export function Header() {
  const { user, demoMode, demoLoginAllowed, googleLoginConfigured, redditLoginConfigured, emailLoginConfigured, requireLogin, demoLogin, logout, loading, authNotice, dismissAuthNotice } = useAuth();
  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link href="/" className="logo">
          <span className="logo-mark" aria-hidden="true">◆</span> Exile Board
        </Link>
        <nav className="header-nav">
          <Link href="/new" className="btn btn-primary">
            New post
          </Link>
          {loading ? (
            <span className="muted">…</span>
          ) : user ? (
            <>
              <span className="user-chip">
                {user.displayName}
                {user.isAdmin && <span className="badge badge-admin">admin</span>}
                {user.isDemo && <span className="badge">demo</span>}
                {user.poeAccountName && <span className="badge badge-verified">PoE ✓</span>}
              </span>
              <button className="btn btn-ghost" onClick={() => void logout()}>
                Sign out
              </button>
            </>
          ) : (
            <>
              {googleLoginConfigured && (
                <a className="btn" href="/api/auth/google">
                  Continue with Google
                </a>
              )}
              {redditLoginConfigured && (
                <a className="btn" href="/api/auth/reddit">
                  Continue with Reddit
                </a>
              )}
              {emailLoginConfigured && (
                <button className="btn" onClick={() => requireLogin()}>
                  Sign in with email
                </button>
              )}
              {demoLoginAllowed && (
                <button className="btn btn-ghost" onClick={() => void demoLogin()}>
                  Demo login
                </button>
              )}
              <button className="btn btn-ghost" onClick={() => requireLogin()}>
                PoE login
              </button>
            </>
          )}
        </nav>
      </div>
      {authNotice && (
        <div
          className={`auth-banner auth-banner-${authNotice.kind}`}
          role={authNotice.kind === "error" ? "alert" : "status"}
        >
          <span>{authNotice.message}</span>
          <button
            className="auth-banner-dismiss"
            onClick={dismissAuthNotice}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}
      {demoMode && (
        <div className="demo-banner">
          Demo mode — showing seeded <strong>sample data</strong> with a mock login. Connect Supabase
          (see README) to go live.
        </div>
      )}
    </header>
  );
}
