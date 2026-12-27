import type { Category } from "../types";
import type { IngestItem } from "./types";

/**
 * Keyword filter + category classifier for ingested items.
 *
 * Reject rules drop non-issues (price checks, showcases, trading posts,
 * account/support problems, RMT, memes, pure questions, too-short titles).
 * Everything ambiguous is kept and lands in the admin review queue — the
 * filter only removes things that are clearly not board cards.
 *
 * A category supplied by the source (bug-report board, curated import) wins
 * over keyword classification, but reject rules still apply.
 */

export interface Classification {
  keep: boolean;
  category: Category;
  /** Why the item was rejected, or which rule picked the category. */
  reason: string;
}

interface RejectRule {
  reason: string;
  pattern: RegExp;
}

const REJECT_RULES: RejectRule[] = [
  {
    reason: "price check",
    // "pc" alone is a computer in bug reports ("my PC crashes") — only the
    // trading shorthand forms count.
    pattern: /\bprice\s*check\b|^\s*\[?p\/?c\]?\b|\bp\/c\b|how much is (this|it) worth/i,
  },
  {
    reason: "showcase",
    pattern: /\b(showcase|show off|shitpost|fluff)\b|look at my\b|crafted this\b/i,
  },
  {
    reason: "trading post",
    pattern: /\b(wts|wtb|wtt)\b/i,
  },
  {
    reason: "account/support issue",
    pattern:
      /\b(banned|ban appeal|account (locked|hacked|stolen|recovery|disabled)|support ticket|refund|charged twice|payment (failed|issue|problem)|purchase (failed|not received|missing)|points? (not received|missing)|mtx (refund|missing|not received)|microtransaction (refund|missing))\b/i,
  },
  {
    reason: "rmt",
    pattern: /\brmt\b|real[-\s]money trading|\b(buy|sell) (currency|divines?|exalts?|chaos)\b/i,
  },
  {
    reason: "meme",
    pattern: /\bmeme\b/i,
  },
  {
    reason: "question title",
    // Pure questions ("How do I...?", "Where is...?") are help requests, not
    // feedback cards. A question word without "?" is often a statement.
    pattern:
      /^\s*(how|where|why|what|when|which|who|can i|can you|does|do i|is there|are there|anyone|has anyone)\b[^.!]*\?/i,
  },
];

const PERFORMANCE_PATTERN =
  /\b(crash|crashes|crashed|crashing|ctd|freeze|freezes|frozen|freezing|disconnect|disconnects|disconnected|fps|frame ?rate|lag|laggy|lagging|stutter|stuttering|latency|ping|server|rubber ?banding|loading screen|infinite loading)\b/i;

const QOL_UI_PATTERN =
  /\b(ui|interface|tooltip|stash tab|search filter|loot filter|filter|inventory|sort(ing)?|hotkey|keybind|button|menu|hud|minimap|map overlay|controller|gamepad|console ui|text size|font|colour ?blind|color ?blind|accessibility)\b/i;

const BALANCE_PATTERN =
  /\b(balance|damage|nerf|buff|drop rate|drop rates|loot (is|feels)|too (strong|weak|hard|easy|rare|common)|overpowered|underpowered|op\b|scaling|reward(s)? (are|is|feel))\b/i;

const BUG_PATTERN =
  /\b(bug|bugged|broken|not working|doesn'?t work|does not work|stuck|soft ?lock|can'?t (progress|complete|enter|leave|interact)|missing (npc|quest|item)|quest (bug|broken|stuck))\b/i;

/**
 * Classify one item. `item.category` (board/flair/curator supplied) wins for
 * the category; reject rules run regardless.
 */
export function classify(
  item: Pick<IngestItem, "title" | "category">,
): Classification {
  const title = item.title.trim();
  const fallbackCategory: Category = item.category ?? "other-feedback";

  if (title.length < 10) {
    return { keep: false, category: fallbackCategory, reason: "title too short" };
  }
  for (const rule of REJECT_RULES) {
    if (rule.pattern.test(title)) {
      return { keep: false, category: fallbackCategory, reason: rule.reason };
    }
  }

  if (item.category) {
    return { keep: true, category: item.category, reason: "source-provided category" };
  }
  if (PERFORMANCE_PATTERN.test(title)) {
    return { keep: true, category: "performance-technical", reason: "performance keyword" };
  }
  if (QOL_UI_PATTERN.test(title)) {
    return { keep: true, category: "qol-ui", reason: "ui/qol keyword" };
  }
  if (BALANCE_PATTERN.test(title)) {
    return { keep: true, category: "gameplay-balance", reason: "balance keyword" };
  }
  if (BUG_PATTERN.test(title)) {
    return { keep: true, category: "bugs", reason: "bug keyword" };
  }
  return { keep: true, category: "other-feedback", reason: "default category" };
}
