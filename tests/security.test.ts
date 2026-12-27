import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { pickCuratorCandidate, type CuratorCandidateRow } from "../lib/curator.ts";
import {
  ANONYMOUS_DISPLAY_NAME,
  CURATOR_DISPLAY_NAME,
  deriveDisplayName,
  isReservedDisplayName,
  normalizeDisplayName,
  publicAuthorName,
} from "../lib/displayName.ts";
import { contentSecurityPolicy, securityHeaders } from "../lib/headers.ts";
import { sanitizeEngagement } from "../lib/ingest/engagement.ts";
import { isOriginAllowed } from "../lib/origin.ts";
import {
  assertSessionSecretConfigured,
  decodeSession,
  encodeSession,
} from "../lib/sessionCodec.ts";
import type { SessionUser } from "../lib/types.ts";

describe("reserved display names", () => {
  test("exact reserved names are flagged", () => {
    for (const name of [
      "Exile Board Curator",
      "Exile Board",
      "Admin",
      "Moderator",
      "GGG",
      "Grinding Gear Games",
    ]) {
      assert.equal(isReservedDisplayName(name), true, name);
    }
  });

  test("normalization defeats case/punctuation/spacing variants", () => {
    for (const name of [
      "exile board curator",
      "EXILE-BOARD_CURATOR",
      "ExileBoardCurator",
      "  admin  ",
      "a.d.m.i.n",
      "g_g_g",
      "GrindingGearGames",
      "exile   board",
    ]) {
      assert.equal(isReservedDisplayName(name), true, name);
    }
    assert.equal(normalizeDisplayName("Exile-Board_Curator"), "exileboardcurator");
  });

  test("ordinary names are not reserved", () => {
    for (const name of ["Jane Doe", "Administrator", "Admin2", "GGG Fan", "Exile", ""]) {
      assert.equal(isReservedDisplayName(name), false, name);
    }
    assert.equal(isReservedDisplayName(null), false);
    assert.equal(isReservedDisplayName(undefined), false);
  });

  test("derivation never yields a reserved name", () => {
    // Reserved profile name falls through to the email token.
    assert.equal(deriveDisplayName("Exile Board Curator", "jane.doe@example.com"), "Jane");
    assert.equal(deriveDisplayName("Admin", "jane.doe@example.com"), "Jane");
    // Reserved email token falls through to Exile+hash.
    assert.match(deriveDisplayName(null, "admin@example.com"), /^Exile[0-9a-z]{4}$/);
    assert.match(deriveDisplayName("GGG", "ggg@example.com"), /^Exile[0-9a-z]{4}$/);
    assert.match(deriveDisplayName(null, "moderator+tag@example.com"), /^Exile[0-9a-z]{4}$/);
  });

  test("stored reserved names are masked at display time", () => {
    assert.equal(publicAuthorName(CURATOR_DISPLAY_NAME), ANONYMOUS_DISPLAY_NAME);
    assert.equal(publicAuthorName("Admin"), ANONYMOUS_DISPLAY_NAME);
    assert.equal(
      publicAuthorName(CURATOR_DISPLAY_NAME, { hasSources: true }),
      ANONYMOUS_DISPLAY_NAME,
    );
    // Seeded cards still show the curator role.
    assert.equal(
      publicAuthorName("Whoever", { isSeeded: true }),
      CURATOR_DISPLAY_NAME,
    );
  });
});

describe("curator resolution (name-squat safe)", () => {
  const row = (id: string, created_at: string): CuratorCandidateRow => ({
    id,
    display_name: CURATOR_DISPLAY_NAME,
    created_at,
  });

  test("picks the identity-less curator, never a squatter with identities", () => {
    const squatter = row("squatter", "2026-01-01T00:00:00Z"); // earlier!
    const curator = row("curator", "2026-06-01T00:00:00Z");
    const picked = pickCuratorCandidate([squatter, curator], new Set(["squatter"]));
    assert.equal(picked?.id, "curator");
  });

  test("earliest identity-less row wins among several", () => {
    const later = row("later", "2026-06-01T00:00:00Z");
    const earlier = row("earlier", "2026-01-01T00:00:00Z");
    assert.equal(pickCuratorCandidate([later, earlier], new Set())?.id, "earlier");
  });

  test("only squatters -> null (caller creates a fresh curator)", () => {
    const squatter = row("squatter", "2026-01-01T00:00:00Z");
    assert.equal(pickCuratorCandidate([squatter], new Set(["squatter"])), null);
    assert.equal(pickCuratorCandidate([], new Set()), null);
  });
});

describe("origin check", () => {
  test("no Origin header passes (curl / service token / cron)", () => {
    assert.equal(isOriginAllowed({ origin: null, host: "example.com" }), true);
    assert.equal(isOriginAllowed({ origin: "", host: "example.com" }), true);
  });

  test("matching origin passes, including ports and case", () => {
    assert.equal(
      isOriginAllowed({ origin: "https://example.com", host: "example.com" }),
      true,
    );
    assert.equal(
      isOriginAllowed({ origin: "http://localhost:3000", host: "localhost:3000" }),
      true,
    );
    assert.equal(
      isOriginAllowed({ origin: "https://EXAMPLE.com", host: "example.com" }),
      true,
    );
  });

  test("cross-site, malformed, or host-less origins are rejected", () => {
    assert.equal(
      isOriginAllowed({ origin: "https://evil.example", host: "example.com" }),
      false,
    );
    assert.equal(
      isOriginAllowed({ origin: "https://example.com.evil.example", host: "example.com" }),
      false,
    );
    assert.equal(isOriginAllowed({ origin: "not a url", host: "example.com" }), false);
    assert.equal(isOriginAllowed({ origin: "https://example.com", host: null }), false);
  });
});

describe("security headers", () => {
  test("policy blocks framing and sniffing, restricts sources", () => {
    const headers = Object.fromEntries(securityHeaders(false).map((h) => [h.key, h.value]));
    assert.equal(headers["X-Frame-Options"], "DENY");
    assert.equal(headers["X-Content-Type-Options"], "nosniff");
    assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
    assert.match(headers["Permissions-Policy"], /camera=\(\)/);
    const csp = headers["Content-Security-Policy"];
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /object-src 'none'/);
    assert.match(csp, /base-uri 'self'/);
    // Production CSP must not allow eval.
    assert.ok(!csp.includes("'unsafe-eval'"));
    assert.ok(contentSecurityPolicy(true).includes("'unsafe-eval'"));
  });
});

describe("engagement sanitization (import caps)", () => {
  test("accepts flat scalar engagement", () => {
    const result = sanitizeEngagement({ replies: 755, views: 79537, score: 12 });
    assert.deepEqual(result, { engagement: { replies: 755, views: 79537, score: 12 } });
    assert.deepEqual(sanitizeEngagement(undefined), { engagement: {} });
    assert.deepEqual(sanitizeEngagement(null), { engagement: {} });
  });

  test("rejects oversized / nested / non-finite engagement", () => {
    const manyKeys = Object.fromEntries(
      Array.from({ length: 21 }, (_, i) => [`k${i}`, i]),
    );
    assert.ok("error" in sanitizeEngagement(manyKeys));
    assert.ok("error" in sanitizeEngagement({ nested: { a: 1 } }));
    assert.ok("error" in sanitizeEngagement({ list: [1, 2] }));
    assert.ok("error" in sanitizeEngagement({ replies: Number.NaN }));
    assert.ok("error" in sanitizeEngagement({ note: "x".repeat(201) }));
    assert.ok("error" in sanitizeEngagement("nope"));
    assert.ok("error" in sanitizeEngagement([1, 2, 3]));
  });
});

describe("session secret fail-closed", () => {
  const USER: SessionUser = {
    id: "user-1",
    displayName: "Jane",
    poeAccountName: null,
    isAdmin: false,
    isDemo: false,
  };
  const KEYS = [
    "NODE_ENV",
    "SESSION_SECRET",
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
  ] as const;

  function withEnv(env: Record<string, string | undefined>, fn: () => void) {
    const mutableEnv = process.env as Record<string, string | undefined>;
    const saved = Object.fromEntries(KEYS.map((k) => [k, mutableEnv[k]]));
    try {
      for (const k of KEYS) {
        if (env[k] === undefined) delete mutableEnv[k];
        else mutableEnv[k] = env[k];
      }
      fn();
    } finally {
      for (const k of KEYS) {
        if (saved[k] === undefined) delete mutableEnv[k];
        else mutableEnv[k] = saved[k];
      }
    }
  }

  const prodSupabase = {
    NODE_ENV: "production",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SECRET_KEY: "sb_secret_test",
  };

  test("production + Supabase + missing/short secret throws", () => {
    withEnv({ ...prodSupabase, SESSION_SECRET: undefined }, () => {
      assert.throws(() => assertSessionSecretConfigured(), /SESSION_SECRET/);
      assert.throws(() => encodeSession(USER), /SESSION_SECRET/);
      assert.throws(() => decodeSession("a.b"), /SESSION_SECRET/);
    });
    withEnv({ ...prodSupabase, SESSION_SECRET: "too-short" }, () => {
      assert.throws(() => encodeSession(USER), /SESSION_SECRET/);
    });
  });

  test("production + Supabase + strong secret works", () => {
    withEnv({ ...prodSupabase, SESSION_SECRET: "x".repeat(64) }, () => {
      assert.doesNotThrow(() => assertSessionSecretConfigured());
      assert.deepEqual(decodeSession(encodeSession(USER)), USER);
    });
  });

  test("demo production and dev keep the fallback", () => {
    // Production without Supabase = demo preview: no throw.
    withEnv({ NODE_ENV: "production", SESSION_SECRET: undefined }, () => {
      assert.doesNotThrow(() => assertSessionSecretConfigured());
      assert.deepEqual(decodeSession(encodeSession(USER)), USER);
    });
    // Development with Supabase configured: no throw.
    withEnv(
      { NODE_ENV: "development", SUPABASE_URL: "https://example.supabase.co",
        SUPABASE_SECRET_KEY: "sb_secret_test", SESSION_SECRET: undefined },
      () => assert.doesNotThrow(() => assertSessionSecretConfigured()),
    );
  });
});
