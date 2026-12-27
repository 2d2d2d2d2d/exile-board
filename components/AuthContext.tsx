"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { SessionUser } from "@/lib/types";

interface AuthState {
  user: SessionUser | null;
  demoMode: boolean;
  demoLoginAllowed: boolean;
  googleLoginConfigured: boolean;
  redditLoginConfigured: boolean;
  emailLoginConfigured: boolean;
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

function EmailAuthForm({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resent, setResent] = useState(false);

  const switchMode = (next: "login" | "signup") => {
    setMode(next);
    setError(null);
    setErrorCode(null);
    setNotice(null);
    setResent(false);
  };

  const resend = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/email/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || "Could not resend — please try again later.");
      setResent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not resend — please try again later.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setErrorCode(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/auth/email/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          mode === "signup" ? { email, password, displayName } : { email, password },
        ),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorCode(typeof json.code === "string" ? json.code : null);
        throw new Error(json.error || "Something went wrong — please try again.");
      }
      if (json.user) {
        onSignedIn(json.user as SessionUser);
        return;
      }
      // Signup: confirmation link sent, no session until confirmed + login.
      setNotice(
        "Check your email — click the confirmation link to activate your account, then sign in here.",
      );
      setMode("login");
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong — please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="email-auth">
      <div className="auth-divider" aria-hidden="true">
        <span>or</span>
      </div>
      <div className="auth-tabs" role="group" aria-label="Email account">
        <button
          type="button"
          className={mode === "login" ? "auth-tab auth-tab-active" : "auth-tab"}
          aria-pressed={mode === "login"}
          onClick={() => switchMode("login")}
        >
          Sign in
        </button>
        <button
          type="button"
          className={mode === "signup" ? "auth-tab auth-tab-active" : "auth-tab"}
          aria-pressed={mode === "signup"}
          onClick={() => switchMode("signup")}
        >
          Create account
        </button>
      </div>
      <form className="auth-form" onSubmit={(e) => void submit(e)}>
        {mode === "signup" && (
          <div className="field">
            <label htmlFor="auth-display-name">Display name</label>
            <input
              id="auth-display-name"
              className="text-input"
              type="text"
              autoComplete="name"
              minLength={2}
              maxLength={40}
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="auth-email">Email</label>
          <input
            id="auth-email"
            className="text-input"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            className="text-input"
            type="password"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            minLength={mode === "signup" ? 10 : undefined}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {mode === "signup" && <span className="muted">At least 10 characters.</span>}
        </div>
        {notice && (
          <p className="form-notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
          {busy
            ? "Please wait…"
            : mode === "signup"
              ? "Create account"
              : "Sign in with email"}
        </button>
        {(notice || errorCode === "email_not_confirmed") &&
          (resent ? (
            <p className="muted" role="status">
              If that email needs confirmation, a new link is on its way.
            </p>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-block"
              disabled={busy || !email}
              onClick={() => void resend()}
            >
              Resend confirmation email
            </button>
          ))}
      </form>
    </div>
  );
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [demoMode, setDemoMode] = useState(false);
  const [demoLoginAllowed, setDemoLoginAllowed] = useState(false);
  const [googleLoginConfigured, setGoogleLoginConfigured] = useState(false);
  const [redditLoginConfigured, setRedditLoginConfigured] = useState(false);
  const [emailLoginConfigured, setEmailLoginConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [authNoticeKind, setAuthNoticeKind] = useState<"success" | "error" | null>(null);
  const [authNoticeReason, setAuthNoticeReason] = useState<string | null>(null);
  const [authNoticeMessage, setAuthNoticeMessage] = useState<string | null>(null);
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
      setEmailLoginConfigured(Boolean(json.providers?.email));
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
    if (auth === "email-confirmed") {
      // Landed from the Supabase confirmation link. It also carries auth
      // tokens in the URL hash — strip those below instead of keeping them
      // in the address bar / history. We don't use them; the user signs in
      // with their password.
      setAuthNoticeKind("success");
      setAuthNoticeMessage("Email confirmed — sign in to continue.");
      setLoginPromptOpen(true);
    } else if (auth.endsWith("-ok")) {
      setAuthNoticeKind("success");
    } else if (
      auth.endsWith("-failed") ||
      auth.endsWith("-error") ||
      auth.endsWith("-not-configured")
    ) {
      setAuthNoticeKind("error");
      // Allowlist only, so arbitrary URL text never lands in the banner.
      const reason = params.get("reason");
      if (reason && ["state", "code", "exchange", "upsert", "banned"].includes(reason)) {
        setAuthNoticeReason(reason);
      }
    }
    params.delete("auth");
    params.delete("reason");
    const query = params.toString();
    window.history.replaceState(
      null,
      "",
      window.location.pathname +
        (query ? `?${query}` : "") +
        (auth === "email-confirmed" ? "" : window.location.hash),
    );
  }, []);

  const authNotice =
    authNoticeKind === "success"
      ? {
          kind: "success" as const,
          message:
            authNoticeMessage ??
            (user ? `Signed in — welcome, ${user.displayName}!` : "Signed in — welcome!"),
        }
      : authNoticeKind === "error"
        ? {
            kind: "error" as const,
            message:
              authNoticeReason === "banned"
                ? "Your account is suspended."
                : authNoticeReason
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
        emailLoginConfigured,
        loading,
        authNotice,
        dismissAuthNotice: () => {
          setAuthNoticeKind(null);
          setAuthNoticeReason(null);
          setAuthNoticeMessage(null);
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
            {emailLoginConfigured && (
              <EmailAuthForm
                onSignedIn={(signedInUser) => {
                  setUser(signedInUser);
                  setLoginPromptOpen(false);
                  setAuthNoticeMessage(null);
                  setAuthNoticeReason(null);
                  setAuthNoticeKind("success");
                }}
              />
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
