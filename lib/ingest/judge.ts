import { aiJudgeApiKey, aiJudgeBaseUrl, aiJudgeConfigured, aiJudgeModel } from "../env";
import type { CandidatePost, IngestItem } from "./types";

/**
 * Optional LLM judge for the ambiguous dedupe band (score 0.55-0.85).
 * Lexical matching alone can't tell "crash entering maps" from "crash
 * leaving maps"; the judge compares the incoming thread with the candidate
 * card and answers same-issue or not. Only a confident "same" auto-links —
 * everything else stays in the human review queue.
 *
 * Any OpenAI-compatible chat-completions endpoint works (AI_JUDGE_BASE_URL /
 * AI_JUDGE_MODEL / AI_JUDGE_API_KEY). Unconfigured or any error => null,
 * which the pipeline treats as "no verdict, queue it". The API key and
 * prompt bodies are never logged.
 */

export interface JudgeVerdict {
  sameIssue: boolean;
  /** 0..1 */
  confidence: number;
  reason: string;
}

const TIMEOUT_MS = 15_000;

function buildPrompt(item: IngestItem, candidate: CandidatePost): string {
  const excerpt = (item.bodyExcerpt ?? "").slice(0, 1000);
  return [
    "You deduplicate community issue reports for a Path of Exile feedback board.",
    "Decide whether the incoming report and the existing card describe the SAME issue",
    "(same bug/feedback, even if worded differently) or two different issues that",
    "merely share keywords. Different symptoms, different game systems, or a fix",
    "request vs a bug report of the same system are NOT the same issue.",
    "",
    `Incoming report (${item.game}):`,
    `Title: ${item.title}`,
    excerpt ? `Excerpt: ${excerpt}` : "Excerpt: (none)",
    "",
    `Existing card (${candidate.game}, ${candidate.category}):`,
    `Title: ${candidate.title}`,
    `Description: ${candidate.description.slice(0, 1500)}`,
    "",
    'Reply with JSON only: {"sameIssue": boolean, "confidence": number 0..1, "reason": string}',
  ].join("\n");
}

function parseVerdict(content: string): JudgeVerdict | null {
  // Defensive: tolerate code fences / prose around the JSON object.
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.slice(start, end + 1));
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.sameIssue !== "boolean") return null;
  const rawConfidence = typeof obj.confidence === "number" ? obj.confidence : NaN;
  if (!Number.isFinite(rawConfidence)) return null;
  return {
    sameIssue: obj.sameIssue,
    confidence: Math.max(0, Math.min(1, rawConfidence)),
    reason: typeof obj.reason === "string" ? obj.reason.slice(0, 500) : "",
  };
}

async function callJudge(
  apiKey: string,
  prompt: string,
  withJsonFormat: boolean,
): Promise<Response> {
  return fetch(`${aiJudgeBaseUrl()}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: aiJudgeModel(),
      temperature: 0,
      ...(withJsonFormat ? { response_format: { type: "json_object" } } : {}),
      messages: [
        { role: "system", content: "You are a precise deduplication judge. Reply with JSON only." },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
}

/**
 * Judge one ambiguous pair. Returns null when the judge is unconfigured or
 * anything goes wrong — callers must treat null as "queue for a human".
 */
export async function judgeAmbiguous(
  item: IngestItem,
  candidate: CandidatePost,
): Promise<JudgeVerdict | null> {
  if (!aiJudgeConfigured()) return null;
  const apiKey = aiJudgeApiKey();
  if (!apiKey) return null;
  const prompt = buildPrompt(item, candidate);
  try {
    let res = await callJudge(apiKey, prompt, true);
    if (res.status === 400) {
      // Some OpenAI-compatible endpoints reject response_format — retry plain.
      res = await callJudge(apiKey, prompt, false);
    }
    if (!res.ok) {
      console.error(`ingest judge: HTTP ${res.status}`);
      return null;
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== "string") return null;
    return parseVerdict(content);
  } catch (err) {
    console.error(
      `ingest judge: ${err instanceof Error ? err.name : "request failed"}`,
    );
    return null;
  }
}
