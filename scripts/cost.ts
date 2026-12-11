/**
 * List-cost estimation for nextjs.org/evals.
 *
 * Tokens are extracted from each run's transcript-raw.jsonl and multiplied by
 * public list prices. Two halves, deliberately separated: token counts are
 * facts about a run and never change; prices do, so they live in one table
 * that is refreshed when a re-export runs.
 *
 * "List cost" means the published per-token rate, not a negotiated or
 * subscription rate — a buyer comparing models at today's rack prices.
 */

import { registeredModelPricing } from './models.ts';

/** Token usage for one run, normalized across agent harnesses. */
export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** List price per 1M tokens. */
export interface Pricing {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/**
 * List prices per 1M tokens, keyed by the board (base) experiment slug.
 * --agents-md variants resolve to the same entry via AGENTS_MD_PAIRS.
 *
 * Anthropic / Google / OpenAI / Moonshot / Z.ai / xAI / MiniMax values are a
 * snapshot of models.dev. Cursor Composer is not on models.dev; its rates come
 * from cursor.com/docs/models-and-pricing (Standard tier).
 *
 * null = do not estimate a cost (rendered as N/A).
 *
 * When adding a model, add its price here or /evals shows N/A for that row.
 */
export const MODEL_PRICING: Record<string, Pricing | null> = {
  ...registeredModelPricing(),
  "gpt-6.2-astra-high": {"input":8,"output":40,"cacheRead":0.4,"cacheWrite":10},
  "gpt-6.2-sol-high": {"input":2,"output":10,"cacheRead":0.1,"cacheWrite":2.5},
  "claude-fable-5.2-high": {"input":8,"output":40,"cacheRead":0.2,"cacheWrite":10},
  "gemini-4-neon": {"input":3,"output":15,"cacheRead":0.15,"cacheWrite":0},
  // Same in/out/cache-write as Fable 5, but cache reads are a quarter of it
  // ($0.25 vs $1 per 1M) — the gateway catalog's `anthropic/claude-fable-5.1`
  // entry as of 2026-09-09. Claude Code caches heavily, so that difference
  // does real work on the exported cost.
  'claude-fable-5.1': { input: 10, output: 50, cacheRead: 0.25, cacheWrite: 12.5 },
  'claude-fable-5': { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 },
  // AI Gateway catalog, 2026-09-22.
  'claude-opus-5.5-high': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-opus-5': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  // Anthropic's Sonnet 5.5 announcement confirms Sonnet 5 still costs 2/10/0.2/2.5.
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'claude-opus-4.6': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4.7': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4.8': { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-4.5': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'claude-sonnet-4.6': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  'cursor-composer-2.0': { input: 0.5, output: 2.5, cacheRead: 0.2, cacheWrite: 0 }, // cursor.com, Standard
  'cursor-composer-2.5': { input: 0.5, output: 2.5, cacheRead: 0.2, cacheWrite: 0 }, // cursor.com, Standard
  'gemini-3-pro-preview-gemini-cli': { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0 },
  'gemini-3.1-pro-preview': { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0 },
  // Introductory pricing through 2026-12-31; input/output double to 1.5/7.5 on
  // 2027-01-01, so this row needs a re-export then even if nothing is rerun.
  // The gateway catalog and the models.dev `vercel` entry agree on all three
  // rates as of 2026-09-11. Caching is implicit (no write rate is published),
  // so cacheWrite is 0 rather than unpriced.
  'gemini-3.8-flash': { input: 0.75, output: 3.75, cacheRead: 0.075, cacheWrite: 0 },
  // AI Gateway catalog, 2026-10-13. Caching is implicit, so there is no
  // separately billed cache-write rate.
  'gemini-4-argon': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 0 },
  // AI Gateway catalog, 2026-10-15. Caching is implicit, so there is no
  // separately billed cache-write rate.
  'muse-spark-open': { input: 1.25, output: 4.25, cacheRead: 0.15, cacheWrite: 0 },
  // Mistral's GA pricing (mistral.ai, 2026-10-29) and the AI Gateway catalog
  // `mistral/mistral-large-4` agree on 0.70/2.10/0.07. No cache-write rate.
  'mistral-large-4': { input: 0.7, output: 2.1, cacheRead: 0.07, cacheWrite: 0 },
  'gpt-5.2-codex-xhigh': { input: 1.75, output: 14, cacheRead: 0.175, cacheWrite: 0 },
  'gpt-5.3-codex-xhigh': { input: 1.75, output: 14, cacheRead: 0.175, cacheWrite: 0 },
  'gpt-5.4-xhigh': { input: 2.5, output: 15, cacheRead: 0.25, cacheWrite: 0 },
  'gpt-5.5-pro': { input: 30, output: 180, cacheRead: 0, cacheWrite: 0 }, // never caches; cacheRead moot
  // AI Gateway base-context standard-service prices, verified 2026-10-02.
  'gpt-5.6-sol-ultra': { input: 4, output: 20, cacheRead: 0.4, cacheWrite: 5 },
  // openai/gpt-6-astra's base context tier; the gateway catalog and models.dev
  // vercel entry agree as of 2026-09-08. Over 272k context it doubles to
  // 20/75/2/25 — this table has no tiers, and eval runs stay far below that.
  'gpt-6-astra-high': { input: 10, output: 50, cacheRead: 1, cacheWrite: 12.5 },
  // Base-context standard-service prices from AI Gateway, 2026-09-22.
  'gpt-6-sol-high': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  'gpt-6-luna-high': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  // AI Gateway catalog `openai/gpt-6.1-terra` base context tier, 2026-10-28;
  // matches OpenAI's model page (30-minute cache-write retention). Over 272k
  // context it doubles input/cache and 1.5x output; eval runs stay below that.
  'gpt-6.1-terra-high': { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25 },
  'kimi-k2.5': { input: 0.6, output: 3, cacheRead: 0.1, cacheWrite: 0 },
  'kimi-k2.6': { input: 0.95, output: 4, cacheRead: 0.16, cacheWrite: 0 },
  'kimi-k2.7-code': { input: 0.95, output: 4, cacheRead: 0.19, cacheWrite: 0 },
  'kimi-k3': { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 0 },
  'glm-5.1-opencode': { input: 1.4, output: 4.4, cacheRead: 0.26, cacheWrite: 0 },
  // Cut from 1.4/4.4/0.26 (zai's own rate); gateway and models.dev vercel
  // entry agree as of 2026-08-26.
  'glm-5.2': { input: 0.8, output: 2.55, cacheRead: 0.16, cacheWrite: 0 },
  'grok-4.5': { input: 2, output: 6, cacheRead: 0.3, cacheWrite: 0 },
  'grok-4.6': { input: 2, output: 6, cacheRead: 0.5, cacheWrite: 0 }, // same in/out as 4.5, pricier cache reads
  // AI Gateway base-context prices, verified 2026-10-02. No cache-write rate.
  'grok-4.7': { input: 2, output: 6, cacheRead: 0.5, cacheWrite: 0 },
  'minimax-m2.7': { input: 0.3, output: 1.2, cacheRead: 0.06, cacheWrite: 0.375 },
  'minimax-m3': { input: 0.3, output: 1.2, cacheRead: 0.06, cacheWrite: 0 },
};

/** USD for one run at the given list price. */
export function priceUsage(u: Usage, p: Pricing): number {
  return (
    (u.input * p.input +
      u.output * p.output +
      u.cacheRead * p.cacheRead +
      u.cacheWrite * p.cacheWrite) /
    1_000_000
  );
}

const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' ? (v as Record<string, unknown>) : {};

function parseLines(raw: string): Array<Record<string, unknown>> {
  const events: Array<Record<string, unknown>> = [];
  for (const line of raw.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    try {
      events.push(JSON.parse(t));
    } catch {
      // skip non-JSON lines
    }
  }
  return events;
}

/**
 * Extract normalized token usage from one run's raw transcript. Returns null
 * if the transcript carries no usage (e.g. a timed-out run saves none, and the
 * old Cursor CLI never wrote any).
 *
 * The format is sniffed from event shape rather than passed in, so it stays
 * correct as harnesses are added:
 * - codex: one `turn.completed` with cumulative usage; input_tokens includes
 *   cache reads and writes, which are priced separately from uncached input.
 * - opencode: per `step-finish` part; reasoning tokens billed as output.
 * - claude-code: one API response spans several content-block events that
 *   repeat the same message.id + usage — dedupe by id (max per field) or it
 *   double-counts (~2.5x). input_tokens excludes cache.
 * - gemini: final `result.stats` (input excludes cache; cached separate).
 * - cursor: final `result.usage` with inputTokens/outputTokens/cacheReadTokens.
 */
export function extractRunTokens(raw: string): Usage | null {
  const events = parseLines(raw);
  const u: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let got = false;
  const claudeById = new Map<string, Usage>();

  for (const d of events) {
    const type = d.type as string | undefined;

    if (type === 'turn.completed' && d.usage) {
      const x = obj(d.usage);
      const cached = num(x.cached_input_tokens);
      const cacheWrite = num(x.cache_write_input_tokens);
      u.input += num(x.input_tokens) - cached - cacheWrite;
      u.cacheRead += cached;
      u.cacheWrite += cacheWrite;
      u.output += num(x.output_tokens);
      got = true;
    } else if (type === 'step_finish' && d.part) {
      const p = obj(d.part);
      if (p.type === 'step-finish') {
        const tk = obj(p.tokens);
        const c = obj(tk.cache);
        u.input += num(tk.input);
        u.output += num(tk.output) + num(tk.reasoning);
        u.cacheRead += num(c.read);
        u.cacheWrite += num(c.write);
        got = true;
      }
    } else if (type === 'assistant') {
      const msg = obj(d.message);
      const x = msg.usage ? obj(msg.usage) : undefined;
      if (x) {
        got = true;
        const mid = (msg.id as string) ?? String(claudeById.size);
        const prev = claudeById.get(mid) ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
        claudeById.set(mid, {
          input: Math.max(prev.input, num(x.input_tokens)),
          cacheRead: Math.max(prev.cacheRead, num(x.cache_read_input_tokens)),
          cacheWrite: Math.max(prev.cacheWrite, num(x.cache_creation_input_tokens)),
          output: Math.max(prev.output, num(x.output_tokens)),
        });
      }
    } else if (type === 'result') {
      const stats = obj(d.stats);
      const usage = obj(d.usage);
      if (stats.input_tokens !== undefined) {
        return {
          input: num(stats.input),
          cacheRead: num(stats.cached),
          cacheWrite: 0,
          output: num(stats.output_tokens),
        };
      }
      if (usage.inputTokens !== undefined) {
        // Cursor: inputTokens is uncached; cacheReadTokens is separate.
        u.input += num(usage.inputTokens);
        u.cacheRead += num(usage.cacheReadTokens);
        u.cacheWrite += num(usage.cacheWriteTokens);
        u.output += num(usage.outputTokens);
        got = true;
      }
    }
  }

  if (claudeById.size > 0) {
    for (const mu of claudeById.values()) {
      u.input += mu.input;
      u.output += mu.output;
      u.cacheRead += mu.cacheRead;
      u.cacheWrite += mu.cacheWrite;
    }
  }

  return got ? u : null;
}

/**
 * Fallback for the rare run whose transcript carries no provider-reported
 * usage. Mirrors the Artificial Analysis methodology — provider token counts
 * where available, a canonical estimate otherwise — approximating tokens as
 * text length / 4 (no tokenizer dependency), with assistant-authored text
 * priced as output and everything else as input. Cache traffic is unknowable
 * here, so it prices as uncached — a conservative over-estimate.
 *
 * Callers should always prefer extractRunTokens and only fall back:
 *   extractRunTokens(raw) ?? estimateUsageFromTranscript(raw)
 * Runs with no transcript at all (e.g. timeouts) stay excluded entirely.
 */
export function estimateUsageFromTranscript(raw: string): Usage | null {
  const events = parseLines(raw);
  if (events.length === 0) return null;

  // Sum the lengths of human-visible string fields. Only strings sitting
  // directly under a text-bearing key count (arrays pass the key through;
  // objects reset it), so metadata like role/id/type never inflates the
  // estimate.
  const TEXT_KEYS = new Set(['text', 'content', 'thinking', 'output', 'message']);
  function textLength(v: unknown, keyed: boolean): number {
    if (typeof v === 'string') return keyed ? v.length : 0;
    if (Array.isArray(v)) return v.reduce((n: number, x) => n + textLength(x, keyed), 0);
    if (v && typeof v === 'object') {
      let n = 0;
      for (const [k, x] of Object.entries(v)) {
        n += textLength(x, TEXT_KEYS.has(k));
      }
      return n;
    }
    return 0;
  }

  function isAssistant(d: Record<string, unknown>): boolean {
    if (d.role === 'assistant' || d.type === 'assistant') return true;
    const msg = obj(d.message);
    if (msg.role === 'assistant') return true;
    const part = obj(d.part);
    return part.role === 'assistant';
  }

  let inputChars = 0;
  let outputChars = 0;
  for (const d of events) {
    const len = textLength(d, false);
    if (isAssistant(d)) outputChars += len;
    else inputChars += len;
  }

  if (inputChars + outputChars === 0) return null;
  return {
    input: Math.ceil(inputChars / 4),
    output: Math.ceil(outputChars / 4),
    cacheRead: 0,
    cacheWrite: 0,
  };
}
