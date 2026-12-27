"use client";

import Link from "next/link";
import { useAuth } from "./AuthContext";
import { useGame } from "./GameContext";
import type { Game } from "@/lib/types";

const GAME_OPTIONS: { id: Game; short: string; label: string }[] = [
  { id: "poe1", short: "PoE 1", label: "Path of Exile 1" },
  { id: "poe2", short: "PoE 2", label: "Path of Exile 2" },
];

export function Header() {
  const { user, demoMode, demoLoginAllowed, googleLoginConfigured, redditLoginConfigured, emailLoginConfigured, requireLogin, demoLogin, logout, loading, authNotice, dismissAuthNotice } = useAuth();
  const { game, setGame } = useGame();
  return (
    <header className="site-header">
      <div className="container header-inner">
        <div className="header-left">
          <Link href={`/?game=${game}`} className="logo">
            <span className="logo-mark" aria-hidden="true">◆</span> Exile Board
          </Link>
          <div className="game-switch" role="tablist" aria-label="Game">
            {GAME_OPTIONS.map((g) => (
              <button
                key={g.id}
                role="tab"
                aria-selected={game === g.id}
                aria-label={g.label}
                title={g.label}
                className={`game-switch-btn ${game === g.id ? "game-switch-active" : ""}`}
                onClick={() => setGame(g.id)}
              >
                {g.short}
              </button>
            ))}
          </div>
        </div>
        <nav className="header-nav">
          <Link href={`/new?game=${game}`} className="btn btn-primary">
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
