/**
 * Experiments kept fresh for the public board.
 *
 * Keep the retention rationale in README.md's "Model retention policy" in
 * sync when this list changes. Release automation uses a separate selection
 * below to control recurring spend without changing the public board.
 */
export const TIER_ONE_EXPERIMENTS = [
  // Fable 5.2 shipped ~3 months after Fable 5.1, outside the previous-version
  // carve-out in the retention policy.
  'claude-fable-5.2-high',
  // Opus 5.5 shipped about 60 days after Opus 5, so Opus 5 is tier 2.
  'claude-opus-5.5-high',
  'claude-sonnet-5',
  // GPT-6.3 Astra replaces GPT-6.2 Astra as OpenAI's latest frontier model, and
  // GPT-6.2 Sol replaces GPT 6 Sol (>2 months later); Luna and 6.1 Terra remain
  // current sibling profiles.
  //
  // This is a deliberate single-current-Astra choice, not the retention
  // policy's default: 6.3 landed four days after 6.2 (2026-12-12 vs
  // 2026-12-08), inside the one-month carve-out that would keep both in tier 1.
  'gpt-6.3-astra-high',
  'gpt-6-luna-high',
  'gpt-6.2-sol-high',
  'gpt-6.1-terra-high',
  // Flash and Pro are separate model lines. The Pro experiments remain tier 2
  // until the direct-provider Gemini CLI credentials are available to rerun them.
  'gemini-3.8-flash',
  // Argon and Neon are Google's current Gemini 4 reasoning lines.
  'gemini-4-argon',
  'gemini-4-neon',
  'kimi-k3',
  'kimi-k2.7-code', // Kimi K3 shipped 29 days after it.
  'cursor-composer-2.5',
  'glm-5.2',
  'minimax-m3',
  // Grok 4.7 shipped 40 days after 4.6, outside the carve-out.
  'grok-4.7',
  'pixel-canary',
] as const;

// Monitor the published suite with one stable baseline model to limit recurring
// spend and preserve apples-to-apples release comparisons.
export const TIER_ONE_RELEASE_EXPERIMENTS = ['gpt-6-sol-high'] as const;

export const TIER_ONE_RELEASE_MATRIX = TIER_ONE_RELEASE_EXPERIMENTS.flatMap(
  (name) => [name, `${name}--agents-md`],
);
