"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { SessionUser } from "@/lib/types";

interface AuthState {
  user: SessionUser | null;
  demoMode: boolean;
  demoLoginAllowed: boolean;
  googleLoginConfigured: boolean;
  redditLoginConfigured: boolean;
  loading: boolean;
  authNotice: { kind: "success" | "error"; message: string } | null;
  dismissAuthNotice: () => void;
  loginPromptOpen: boolean;
  requireLogin: () => boolean; // true if signed in; otherwise opens prompt
  closeLoginPrompt: () => void;
  demoLogin: () => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [demoLoginAllowed, setDemoLoginAllowed] = useState(false);
  const [googleLoginConfigured, setGoogleLoginConfigured] = useState(false);
  const [redditLoginConfigured, setRedditLoginConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authNoticeKind, setAuthNoticeKind] = useState<"success" | "error" | null>(null);
  const [authNoticeReason, setAuthNoticeReason] = useState<string | null>(null);
  const [loginPromptOpen, setLoginPromptOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      // no-store: never let the browser serve a pre-login cached response
      // after returning from an OAuth redirect.
      const res = await fetch("/api/auth/me", { cache: "no-store" });
      const json = await res.json();
      setUser(json.user ?? null);
      setDemoMode(Boolean(json.demoMode));
      setDemoLoginAllowed(Boolean(json.demoLoginAllowed));
      setGoogleLoginConfigured(Boolean(json.providers?.google));
      setRedditLoginConfigured(Boolean(json.providers?.reddit));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // OAuth callbacks land on /?auth=<provider>-ok|failed|... — surface the
  // result visibly, then strip the param so a refresh doesn't re-show it.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const auth = params.get("auth");
    if (!auth) return;
    if (auth.endsWith("-ok")) {
      setAuthNoticeKind("success");
    } else if (
      auth.endsWith("-failed") ||
      auth.endsWith("-error") ||
      auth.endsWith("-not-configured")
    ) {
      setAuthNoticeKind("error");
      // Allowlist only, so arbitrary URL text never lands in the banner.
      const reason = params.get("reason");
      if (reason && ["state", "code", "exchange", "upsert"].includes(reason)) {
        setAuthNoticeReason(reason);
      }
    }
    params.delete("auth");
    params.delete("reason");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname + (query ? `?${query}` : "") + window.location.hash,
    );
  }, []);

  const authNotice =
    authNoticeKind === "success"
      ? {
          kind: "success" as const,
          message: user
            ? `Signed in — welcome, ${user.displayName}!`
            : "Signed in — welcome!",
        }
      : authNoticeKind === "error"
        ? {
            kind: "error" as const,
            message: authNoticeReason
              ? `Sign-in didn't complete (reason: ${authNoticeReason}) — please try again.`
              : "Sign-in didn't complete — please try again.",
          }
        : null;

  const requireLogin = useCallback(() => {
    if (user) return true;
    setLoginPromptOpen(true);
    return false;
  }, [user]);

  const demoLogin = useCallback(async () => {
    const res = await fetch("/api/auth/demo", { method: "POST" });
    if (res.ok) {
      const json = await res.json();
      setUser(json.user);
      setLoginPromptOpen(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        demoMode,
        demoLoginAllowed,
        googleLoginConfigured,
        redditLoginConfigured,
        loading,
        authNotice,
        dismissAuthNotice: () => {
          setAuthNoticeKind(null);
          setAuthNoticeReason(null);
        },
        loginPromptOpen,
        requireLogin,
        closeLoginPrompt: () => setLoginPromptOpen(false),
        demoLogin,
        logout,
        refresh,
      }}
    >
      {children}
      {loginPromptOpen && (
        <div className="modal-backdrop" onClick={() => setLoginPromptOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <h2>Sign in to continue</h2>
            <p className="muted">
              One account, one vote — that&apos;s what makes the ranking mean something.
            </p>
            {googleLoginConfigured && (
              <a className="btn btn-primary btn-block" href="/api/auth/google">
                Continue with Google
              </a>
            )}
            {redditLoginConfigured && (
              <a className="btn btn-primary btn-block" href="/api/auth/reddit">
                Continue with Reddit
              </a>
            )}
            <button className="btn btn-block" disabled title="GGG OAuth registration is currently closed">
              Sign in with Path of Exile account (coming when GGG reopens OAuth registration)
            </button>
            {demoLoginAllowed && (
              <button className="btn btn-block" onClick={() => void demoLogin()}>
                Demo login (mock account, preview only)
              </button>
            )}
            <button className="btn btn-ghost btn-block" onClick={() => setLoginPromptOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
}
