/**
 * Export eval results to JSON format for nextjs.org/evals
 *
 * Reads results (with built-in classifications from agent-eval) and
 * exports clean results to agent-results.json.
 *
 * Usage:
 *   pnpm export-results [experiments...]
 *   pnpm export-results  # exports from all experiments
 *
 * Output: agent-results.json (published from main to nextjs.org/evals)
 * Use --check to verify the committed export without writing it.
 */

import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readdir, readFile, writeFile, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { MODEL_PRICING } from './cost.js';
import { readEvalEffort, aggregateEffort, type TokenUsage, type EffortMetrics } from './effort.js';
import { TIER_ONE_EXPERIMENTS } from '../lib/tier-one.js';

const require = createRequire(import.meta.url);
const agentEvalCli = join(
  dirname(require.resolve('@vercel/agent-eval/package.json')),
  'dist/cli.js',
);

interface SummaryJson {
  totalRuns: number;
  passedRuns: number;
  meanDuration: number;
  valid?: boolean;
}

interface AgentResult {
  evalPath: string;
  // The experiment has no valid result for this eval (never ran it, or the
  // eval's content changed since). Counts against the success rate so every
  // experiment is scored over the same canonical eval set.
  notAvailable?: boolean;
  // Mean list cost in USD across this eval's runs, or undefined when the run
  // saved no token usage (e.g. a timeout) or the model has no price entry.
  costUsd?: number;
  tokenUsage?: TokenUsage;
  effort?: { base: EffortMetrics; agentsMd?: EffortMetrics };
  baseResult?: AgentResult['result'] | null;
  result: {
    success: boolean;
    duration: number;
    evalPath: string;
    timestamp: string;
  };
}

import { registeredAgentsMdPairs, registeredModelNames } from './models.ts';

// variant → base experiment (same agent harness). Hoisted to module scope so
// both cost pricing (per eval) and the docs-impact merge resolve the same base.
const AGENTS_MD_PAIRS: Record<string, string> = {
  ...registeredAgentsMdPairs(),
  "gpt-6.2-astra-high--agents-md": "gpt-6.2-astra-high",
  "gpt-6.2-sol-high--agents-md": "gpt-6.2-sol-high",
  "claude-fable-5.2-high--agents-md": "claude-fable-5.2-high",
  "gemini-4-neon--agents-md": "gemini-4-neon",
  'pixel-canary--agents-md': 'pixel-canary',
  'claude-fable-5.1--agents-md': 'claude-fable-5.1',
  'claude-fable-5--agents-md': 'claude-fable-5',
  'claude-opus-5.5-high--agents-md': 'claude-opus-5.5-high',
  'claude-opus-5--agents-md': 'claude-opus-5',
  'claude-sonnet-5--agents-md': 'claude-sonnet-5',
  'claude-opus-4.6--agents-md': 'claude-opus-4.6',
  'claude-opus-4.7--agents-md': 'claude-opus-4.7',
  'claude-opus-4.8--agents-md': 'claude-opus-4.8',
  'claude-sonnet-4.5--agents-md': 'claude-sonnet-4.5',
  'claude-sonnet-4.6--agents-md': 'claude-sonnet-4.6',
  'cursor-composer-2.0--agents-md': 'cursor-composer-2.0',
  'cursor-composer-2.5--agents-md': 'cursor-composer-2.5',
  'gemini-3-pro-preview--agents-md': 'gemini-3-pro-preview-gemini-cli',
  'gemini-3.1-pro-preview--agents-md': 'gemini-3.1-pro-preview',
  'gemini-3.8-flash--agents-md': 'gemini-3.8-flash',
  'gemini-4-argon--agents-md': 'gemini-4-argon',
  'muse-spark-open--agents-md': 'muse-spark-open',
  'mistral-large-4--agents-md': 'mistral-large-4',
  'gpt-5.2-codex-xhigh--agents-md': 'gpt-5.2-codex-xhigh',
  'gpt-5.3-codex-xhigh--agents-md': 'gpt-5.3-codex-xhigh',
  'gpt-5.4-xhigh--agents-md': 'gpt-5.4-xhigh',
  'gpt-5.5-pro--agents-md': 'gpt-5.5-pro',
  'gpt-5.6-sol-ultra--agents-md': 'gpt-5.6-sol-ultra',
  'gpt-6-astra-high--agents-md': 'gpt-6-astra-high',
  'gpt-6-luna-high--agents-md': 'gpt-6-luna-high',
  'gpt-6-sol-high--agents-md': 'gpt-6-sol-high',
  'gpt-6.1-terra-high--agents-md': 'gpt-6.1-terra-high',
  'kimi-k2.5--agents-md': 'kimi-k2.5',
  'kimi-k2.6--agents-md': 'kimi-k2.6',
  'kimi-k2.7-code--agents-md': 'kimi-k2.7-code',
  'kimi-k3--agents-md': 'kimi-k3',
  'minimax-m2.7--agents-md': 'minimax-m2.7',
  'minimax-m3--agents-md': 'minimax-m3',
  'glm-5.1-opencode--agents-md': 'glm-5.1-opencode',
  'glm-5.2--agents-md': 'glm-5.2',
  'grok-4.5--agents-md': 'grok-4.5',
  'grok-4.6--agents-md': 'grok-4.6',
  'grok-4.7--agents-md': 'grok-4.7',
};

/**
 * Mean per-eval list cost across results, over cells that have a cost. Returns
 * null when none do (so an all-timeout or unpriced experiment reads as N/A).
 */
function avgCost(results: AgentResult[]): number | null {
  const costs = results
    .filter((r) => !r.notAvailable && typeof r.costUsd === 'number')
    .map((r) => r.costUsd as number);
  if (costs.length === 0) return null;
  return costs.reduce((a, b) => a + b, 0) / costs.length;
}

interface DocsImpact {
  baseSuccessRate: number;
  docsSuccessRate: number;
  delta: number;
  newlyPassed: string[];
  newlyFailed: string[];
}

interface ExportedData {
  metadata: {
    exportedAt: string;
    measurement?: {
      metric: 'pass@1';
      scoredAttempts: 1;
      infrastructureFailuresExcluded: true;
    };
    evaluationTarget?: {
      kind: 'release' | 'backport' | 'canary';
      version: string;
      ref: string;
      sha: string;
      sourceRunUrl: string;
      evaluatedAt: string;
    };
    experiments: Array<{
      name: string;
      timestamp: string;
      modelName: string;
      agentHarness: string;
      avgDuration?: number;
      // Mean list cost per eval (USD). null = not estimated (no price, or the
      // model's runs carry no usable token usage) — rendered as N/A.
      avgCostUsd?: number | null;
      avgInputTokens?: number | null;
      effort?: { base: EffortMetrics; agentsMd?: EffortMetrics };
      docsImpact?: DocsImpact;
      // 1 = current (fresh full run on the current eval set), 2 = previously
      // measured. See "Model retention policy" in the README.
      tier: 1 | 2;
    }>;
  };
  results: Record<string, AgentResult[]>;
}

/**
 * Tier-1 experiments per the README's "Model retention policy": the latest
 * version of each model family, plus the previous version if and only if the
 * current one was released less than a month after it. Membership implies a
 * commitment to keep the results fresh (rerun on eval-set/canary changes).
 * Everything else exports as tier 2: previously measured, dated, not rerun.
 *
 * gemini-3.1-pro-preview qualifies by the rule but is exported as tier 2 until
 * it can actually be rerun (missing direct-provider API key).
 */
const TIER_1 = new Set<string>(TIER_ONE_EXPERIMENTS);

const MODEL_NAMES: Record<string, string> = {
  ...registeredModelNames(),
  "gpt-6.2-astra-high": "GPT-6.2 Astra (high)",
  "gpt-6.2-astra-high--agents-md": "GPT-6.2 Astra (high) + AGENTS.md",
  "gpt-6.2-sol-high": "GPT-6.2 Sol (high)",
  "gpt-6.2-sol-high--agents-md": "GPT-6.2 Sol (high) + AGENTS.md",
  "claude-fable-5.2-high": "Claude Fable 5.2 (high)",
  "claude-fable-5.2-high--agents-md": "Claude Fable 5.2 (high) + AGENTS.md",
  "gemini-4-neon": "Gemini 4 Neon",
  "gemini-4-neon--agents-md": "Gemini 4 Neon + AGENTS.md",
  'pixel-canary': 'Pixel Canary',
  'pixel-canary--agents-md': 'Pixel Canary + AGENTS.md',
  'claude-fable-5.1': 'Claude Fable 5.1 (high)',
  'claude-fable-5.1--agents-md': 'Claude Fable 5.1 (high) + AGENTS.md',
  'claude-fable-5': 'Claude Fable 5 (high)',
  'claude-fable-5--agents-md': 'Claude Fable 5 (high) + AGENTS.md',
  'claude-opus-5.5-high': 'Claude Opus 5.5 (high)',
  'claude-opus-5.5-high--agents-md': 'Claude Opus 5.5 (high) + AGENTS.md',
  'claude-opus-5': 'Claude Opus 5',
  'claude-opus-5--agents-md': 'Claude Opus 5 + AGENTS.md',
  'claude-sonnet-5': 'Claude Sonnet 5',
  'claude-sonnet-5--agents-md': 'Claude Sonnet 5 + AGENTS.md',
  'claude-opus-4.6': 'Claude Opus 4.6',
  'claude-opus-4.6--agents-md': 'Claude Opus 4.6 + AGENTS.md',
  'claude-opus-4.7': 'Claude Opus 4.7 (max)',
  'claude-opus-4.7--agents-md': 'Claude Opus 4.7 (max) + AGENTS.md',
  'claude-opus-4.8': 'Claude Opus 4.8',
  'claude-opus-4.8--agents-md': 'Claude Opus 4.8 + AGENTS.md',
  'claude-sonnet-4.5': 'Claude Sonnet 4.5',
  'claude-sonnet-4.5--agents-md': 'Claude Sonnet 4.5 + AGENTS.md',
  'claude-sonnet-4.6': 'Claude Sonnet 4.6',
  'claude-sonnet-4.6--agents-md': 'Claude Sonnet 4.6 + AGENTS.md',
  'cursor-composer-2.0': 'Cursor Composer 2.0',
  'cursor-composer-2.0--agents-md': 'Cursor Composer 2.0 + AGENTS.md',
  'cursor-composer-2.5': 'Cursor Composer 2.5',
  'cursor-composer-2.5--agents-md': 'Cursor Composer 2.5 + AGENTS.md',
  'gemini-3-pro-preview--agents-md': 'Gemini 3.0 Pro Preview + AGENTS.md',
  'gemini-3-pro-preview-gemini-cli': 'Gemini 3.0 Pro Preview',
  'gemini-3.1-pro-preview': 'Gemini 3.1 Pro Preview',
  'gemini-3.1-pro-preview--agents-md': 'Gemini 3.1 Pro Preview + AGENTS.md',
  // No effort suffix: OpenCode never sends one for a gateway model — see the
  // comment in experiments/gemini-3.8-flash.ts.
  'gemini-3.8-flash': 'Gemini 3.8 Flash',
  'gemini-3.8-flash--agents-md': 'Gemini 3.8 Flash + AGENTS.md',
  'gemini-4-argon': 'Gemini 4 Argon',
  'gemini-4-argon--agents-md': 'Gemini 4 Argon + AGENTS.md',
  // No effort suffix: OpenCode never sends one for a gateway model — see the
  // comment in experiments/muse-spark-open.ts.
  'muse-spark-open': 'Muse Spark Open',
  'muse-spark-open--agents-md': 'Muse Spark Open + AGENTS.md',
  // No effort suffix, for the same OpenCode reason as Muse Spark Open.
  'mistral-large-4': 'Mistral Large 4',
  'mistral-large-4--agents-md': 'Mistral Large 4 + AGENTS.md',
  'gpt-5.2-codex-xhigh': 'GPT 5.2 Codex (xhigh)',
  'gpt-5.2-codex-xhigh--agents-md': 'GPT 5.2 Codex (xhigh) + AGENTS.md',
  'gpt-5.3-codex-xhigh': 'GPT 5.3 Codex (xhigh)',
  'gpt-5.3-codex-xhigh--agents-md': 'GPT 5.3 Codex (xhigh) + AGENTS.md',
  'gpt-5.4-xhigh': 'GPT 5.4 (xhigh)',
  'gpt-5.4-xhigh--agents-md': 'GPT 5.4 (xhigh) + AGENTS.md',
  'gpt-5.5-pro': 'GPT 5.5 Pro',
  'gpt-5.5-pro--agents-md': 'GPT 5.5 Pro + AGENTS.md',
  'gpt-5.6-sol-ultra': 'GPT 5.6 Sol (ultra)',
  'gpt-5.6-sol-ultra--agents-md': 'GPT 5.6 Sol (ultra) + AGENTS.md',
  'gpt-6-astra-high': 'GPT 6 Astra (high)',
  'gpt-6-astra-high--agents-md': 'GPT 6 Astra (high) + AGENTS.md',
  'gpt-6-luna-high': 'GPT 6 Luna (high)',
  'gpt-6-luna-high--agents-md': 'GPT 6 Luna (high) + AGENTS.md',
  'gpt-6-sol-high': 'GPT 6 Sol (high)',
  'gpt-6-sol-high--agents-md': 'GPT 6 Sol (high) + AGENTS.md',
  'gpt-6.1-terra-high': 'GPT 6.1 Terra (high)',
  'gpt-6.1-terra-high--agents-md': 'GPT 6.1 Terra (high) + AGENTS.md',
  'kimi-k2.5': 'Kimi K2.5',
  'kimi-k2.5--agents-md': 'Kimi K2.5 + AGENTS.md',
  'kimi-k2.6': 'Kimi K2.6',
  'kimi-k2.6--agents-md': 'Kimi K2.6 + AGENTS.md',
  'kimi-k2.7-code': 'Kimi K2.7 Code',
  'kimi-k2.7-code--agents-md': 'Kimi K2.7 Code + AGENTS.md',
  'kimi-k3': 'Kimi K3',
  'kimi-k3--agents-md': 'Kimi K3 + AGENTS.md',
  'minimax-m2.7': 'MiniMax M2.7',
  'minimax-m2.7--agents-md': 'MiniMax M2.7 + AGENTS.md',
  'minimax-m3': 'MiniMax M3',
  'minimax-m3--agents-md': 'MiniMax M3 + AGENTS.md',
  'glm-5.1': 'GLM 5.1',
  'glm-5.1-opencode': 'GLM 5.1',
  'glm-5.1-opencode--agents-md': 'GLM 5.1 + AGENTS.md',
  'glm-5.2': 'GLM 5.2',
  'glm-5.2--agents-md': 'GLM 5.2 + AGENTS.md',
  'grok-4.5': 'Grok 4.5',
  'grok-4.5--agents-md': 'Grok 4.5 + AGENTS.md',
  'grok-4.6': 'Grok 4.6',
  'grok-4.6--agents-md': 'Grok 4.6 + AGENTS.md',
  'grok-4.7': 'Grok 4.7',
  'grok-4.7--agents-md': 'Grok 4.7 + AGENTS.md',
};

const HARNESS_NAMES: Record<string, string> = {
  'claude-code': 'Claude Code',
  'codex': 'Codex',
  'vercel-ai-gateway/codex': 'Codex',
  'vercel-ai-gateway/opencode': 'OpenCode',
  'cursor': 'Cursor',
  'gemini': 'Gemini CLI',
  'vercel-ai-gateway/claude-code': 'Claude Code',
};

function parseTimestamp(ts: string): string {
  const match = ts.match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})\.(\d+)Z$/
  );
  if (match) {
    return `${match[1]}T${match[2]}:${match[3]}:${match[4]}.${match[5]}Z`;
  }
  return ts;
}

async function getAgentHarness(experiment: string): Promise<string> {
  try {
    const configPath = join('experiments', `${experiment}.ts`);
    const content = await readFile(configPath, 'utf-8');
    const match = content.match(/agent:\s*['"]([^'"]+)['"]/);
    if (match) {
      return HARNESS_NAMES[match[1]] || match[1];
    }
  } catch {
    // Config file may not exist for old results
  }
  return 'Unknown';
}

async function main(): Promise<void> {
  const resultsDir = join(process.cwd(), 'results');

  // Canonical eval set: what's in evals/ right now. Every experiment is
  // scored over exactly this set so success rates are comparable.
  const canonicalEvals = (await readdir(join(process.cwd(), 'evals')))
    .filter((d) => !d.startsWith('.'))
    .sort();

  // The runner's staleness verdict. Only evals an experiment has NEVER run
  // (new — e.g. added or renamed upstream) export as notAvailable. Evals
  // whose content changed keep their last measured result until the model
  // is rerun — the board shows the previous measurement, not a hole.
  const missingByExperiment = new Map<string, Set<string>>();
  // Invoke the CLI directly. Running a nested `pnpm exec` from this pnpm
  // script can prepend workspace warnings to stdout, corrupting the JSON.
  const statusRaw = execFileSync(
    process.execPath,
    [agentEvalCli, 'status', '--json'],
    {
      encoding: 'utf-8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const status = JSON.parse(statusRaw) as {
    work: Array<{ experiment: string; new: string[]; changed: string[] }>;
  };
  for (const w of status.work) {
    missingByExperiment.set(w.experiment, new Set(w.new));
  }

  const args = process.argv.slice(2);
  const check = args.includes('--check');
  let experiments = args.filter((arg) => arg !== '--check');
  if (check && experiments.length > 0) {
    throw new Error('--check verifies the full export; do not specify experiments');
  }

  if (experiments.length === 0) {
    // Auto-discover all experiments with results
    const allDirs = (await readdir(resultsDir))
      .filter((d) => !d.startsWith('.'))
      .sort();
    const withResults: string[] = [];
    async function hasSummaryJson(dir: string): Promise<boolean> {
      const entries = (await readdir(dir).catch(() => [] as string[])).filter((e) => !e.startsWith('.'));
      for (const entry of entries) {
        const full = join(dir, entry);
        try {
          await stat(join(full, 'summary.json'));
          return true;
        } catch {
          const s = await stat(full).catch(() => null);
          if (s?.isDirectory() && await hasSummaryJson(full)) return true;
        }
      }
      return false;
    }
    for (const dir of allDirs) {
      if (await hasSummaryJson(join(resultsDir, dir))) {
        withResults.push(dir);
      }
    }
    experiments = withResults;
  }

  console.log(`Exporting from experiments: ${experiments.join(', ')}\n`);

  const exportedData: ExportedData = {
    metadata: {
      exportedAt: new Date().toISOString(),
      experiments: [],
    },
    results: {},
  };

  try {
    exportedData.metadata.evaluationTarget = JSON.parse(
      await readFile(join(process.cwd(), 'evaluation-target.json'), 'utf8'),
    ) as NonNullable<ExportedData['metadata']['evaluationTarget']>;
    exportedData.metadata.measurement = {
      metric: 'pass@1',
      scoredAttempts: 1,
      infrastructureFailuresExcluded: true,
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'ENOENT') throw error;
  }

  for (const experiment of experiments) {
    const expDir = join(resultsDir, experiment);
    try {
      await stat(expDir);
    } catch {
      console.warn(`Experiment not found: ${experiment}`);
      continue;
    }

    // Scan all timestamps and take the latest result per eval
    // Recursively find timestamp-like directories (handles model paths with slashes)
    async function findTimestampDirs(dir: string): Promise<{ts: string, dir: string}[]> {
      const entries = (await readdir(dir).catch(() => [] as string[])).filter((e) => !e.startsWith('.'));
      const results: {ts: string, dir: string}[] = [];
      for (const entry of entries) {
        const full = join(dir, entry);
        const isTimestamp = /^\d{4}-\d{2}-\d{2}T/.test(entry);
        if (isTimestamp) {
          results.push({ts: entry, dir: full});
        } else {
          const s = await stat(full).catch(() => null);
          if (s?.isDirectory()) {
            results.push(...await findTimestampDirs(full));
          }
        }
      }
      return results;
    }
    const timestampEntries = await findTimestampDirs(expDir);
    if (timestampEntries.length === 0) continue;

    const sortedEntries = timestampEntries.sort((a, b) => {
      const da = new Date(parseTimestamp(a.ts));
      const db = new Date(parseTimestamp(b.ts));
      return db.getTime() - da.getTime();
    });

    const latestTimestamp = sortedEntries[0].ts;
    const agentResults: AgentResult[] = [];
    const seenEvals = new Set<string>();

    for (const { ts: timestamp, dir: runDir } of sortedEntries) {
      let evalDirs: string[];
      try {
        evalDirs = await readdir(runDir);
      } catch {
        continue;
      }

      for (const evalDir of evalDirs) {
        if (evalDir.startsWith('.') || seenEvals.has(evalDir)) continue;

        const summaryPath = join(runDir, evalDir, 'summary.json');
        try {
          const summaryRaw = await readFile(summaryPath, 'utf-8');
          const summary: SummaryJson = JSON.parse(summaryRaw);

          // Skip invalid results (infra/timeout failures)
          if (summary.valid === false) continue;

          const { costUsd, tokenUsage } = await readEvalEffort(
            join(runDir, evalDir), summary.totalRuns,
            MODEL_PRICING[AGENTS_MD_PAIRS[experiment] ?? experiment],
          );

          agentResults.push({
            evalPath: evalDir,
            ...(costUsd !== undefined ? { costUsd } : {}),
            tokenUsage,
            result: {
              success: summary.passedRuns > 0,
              duration: summary.meanDuration * 1000,
              evalPath: evalDir,
              timestamp: parseTimestamp(timestamp),
            },
          });
          seenEvals.add(evalDir);
        } catch {
          // Skip evals without valid summary
        }
      }
    }

    if (agentResults.length === 0) {
      console.warn(`No valid results for: ${experiment}`);
      continue;
    }

    // Normalize to the canonical eval set: results for evals that no longer
    // exist are dropped; evals the experiment never ran become explicit
    // notAvailable entries that count against the success rate. Evals whose
    // content changed since the cached result keep that last measurement
    // until the model is rerun.
    const byEval = new Map(agentResults.map((r) => [r.evalPath, r]));
    const missing = missingByExperiment.get(experiment);
    let notAvailableCount = 0;
    const normalized: AgentResult[] = canonicalEvals.map((evalName) => {
      const found = byEval.get(evalName);
      if (found && !missing?.has(evalName)) return found;
      notAvailableCount++;
      return {
        evalPath: evalName,
        notAvailable: true,
        result: {
          success: false,
          duration: 0,
          evalPath: evalName,
          timestamp: parseTimestamp(latestTimestamp),
        },
      };
    });
    if (notAvailableCount > 0) {
      console.warn(
        `${experiment}: ${notAvailableCount}/${canonicalEvals.length} eval(s) not available (never run) — counted as not passed`
      );
    }

    const modelName = MODEL_NAMES[experiment] || experiment;
    const agentHarness = await getAgentHarness(experiment);

    exportedData.metadata.experiments.push({
      name: experiment,
      timestamp: parseTimestamp(latestTimestamp),
      modelName,
      agentHarness,
      // Variants inherit the base experiment's tier so the docsImpact merge
      // below never pairs experiments across tiers.
      tier: TIER_1.has(AGENTS_MD_PAIRS[experiment] ?? experiment) ? 1 : 2,
    });

    exportedData.results[experiment] = normalized;
  }

  // Merge --agents-md variants into base experiments (AGENTS_MD_PAIRS is
  // defined at module scope so per-eval cost pricing resolves the same base).
  for (const [variantName, baseName] of Object.entries(AGENTS_MD_PAIRS)) {
    const baseExp = exportedData.metadata.experiments.find((e) => e.name === baseName);
    const variantExp = exportedData.metadata.experiments.find((e) => e.name === variantName);
    const baseResults = exportedData.results[baseName];
    const variantResults = exportedData.results[variantName];

    if (!baseExp || !variantExp || !baseResults || !variantResults) continue;

    // Compute success rates
    const baseSuccessRate =
      (baseResults.filter((r) => r.result.success).length / baseResults.length) * 100;
    const docsSuccessRate =
      (variantResults.filter((r) => r.result.success).length / variantResults.length) * 100;

    // Find evals that flipped fail→pass and pass→fail. An eval that is
    // notAvailable on either side is not a flip — there is nothing to compare.
    const unavailable = new Set(
      [...baseResults, ...variantResults]
        .filter((r) => r.notAvailable)
        .map((r) => r.evalPath),
    );
    const baseFailSet = new Set(
      baseResults.filter((r) => !r.result.success).map((r) => r.evalPath),
    );
    const basePassSet = new Set(
      baseResults.filter((r) => r.result.success).map((r) => r.evalPath),
    );
    const newlyPassed = variantResults
      .filter(
        (r) =>
          r.result.success &&
          baseFailSet.has(r.evalPath) &&
          !unavailable.has(r.evalPath),
      )
      .map((r) => r.evalPath);
    const newlyFailed = variantResults
      .filter(
        (r) =>
          !r.result.success &&
          basePassSet.has(r.evalPath) &&
          !unavailable.has(r.evalPath),
      )
      .map((r) => r.evalPath);

    // Attach docsImpact to the base experiment
    baseExp.docsImpact = {
      baseSuccessRate: Math.round(baseSuccessRate),
      docsSuccessRate: Math.round(docsSuccessRate),
      delta: Math.round(docsSuccessRate - baseSuccessRate),
      newlyPassed,
      newlyFailed,
    };

    baseExp.effort = { base: aggregateEffort(baseResults), agentsMd: aggregateEffort(variantResults) };
    baseExp.avgInputTokens = aggregateEffort([...baseResults, ...variantResults]).avgInputTokens;

    // Average duration across base + variant runs (seconds), excluding
    // notAvailable placeholders (their duration is 0).
    const allDurationsMs = [...baseResults, ...variantResults]
      .filter((r) => !r.notAvailable)
      .map((r) => r.result.duration);
    baseExp.avgDuration =
      allDurationsMs.reduce((a, b) => a + b, 0) / allDurationsMs.length / 1000;

    // Average list cost per eval across base + variant, over cells that have a
    // cost (a timed-out eval has none and is simply left out). null when the
    // model has no price at all → N/A on the board.
    baseExp.avgCostUsd = MODEL_PRICING[baseName]
      ? avgCost([...baseResults, ...variantResults])
      : null;

    // Use the newer of base / variant timestamps
    if (new Date(variantExp.timestamp) > new Date(baseExp.timestamp)) {
      baseExp.timestamp = variantExp.timestamp;
    }

    // Keep the historical docs-backed result and preserve each condition's
    // score and effort so task details no longer imply a shared duration/cost.
    const baseByEval = new Map(baseResults.map((r) => [r.evalPath, r]));
    exportedData.results[baseName] = variantResults.map((r) => {
      const base = baseByEval.get(r.evalPath);
      return {
        ...r,
        baseResult: base && !base.notAvailable ? base.result : null,
        effort: {
          base: aggregateEffort(base ? [base] : []),
          agentsMd: aggregateEffort([r]),
        },
      };
    });

    // Remove the variant from metadata and results
    exportedData.metadata.experiments = exportedData.metadata.experiments.filter(
      (e) => e.name !== variantName,
    );
    delete exportedData.results[variantName];
  }

  // Fill avgDuration / avgCostUsd for experiments that didn't go through the
  // merge (standalone, no --agents-md pair).
  for (const exp of exportedData.metadata.experiments) {
    const results = exportedData.results[exp.name];
    if (!results || results.length === 0) continue;
    if (!exp.effort) {
      exp.effort = { base: aggregateEffort(results) };
      exportedData.results[exp.name] = results.map((r) => ({
        ...r,
        effort: { base: aggregateEffort([r]) },
      }));
      exp.avgInputTokens = exp.effort.base.avgInputTokens;
    }
    if (exp.avgDuration === undefined) {
      const durations = results
        .filter((r) => !r.notAvailable)
        .map((r) => r.result.duration);
      if (durations.length > 0) {
        exp.avgDuration =
          durations.reduce((a, b) => a + b, 0) / durations.length / 1000;
      }
    }
    if (exp.avgCostUsd === undefined) {
      exp.avgCostUsd = MODEL_PRICING[exp.name] ? avgCost(results) : null;
    }
  }

  // Internal run means are already represented in the condition comparison.
  for (const results of Object.values(exportedData.results)) {
    for (const result of results) delete result.tokenUsage;
  }

  // Count stats
  let totalSuccess = 0;
  let totalResults = 0;
  let totalNotAvailable = 0;
  for (const results of Object.values(exportedData.results)) {
    for (const r of results) {
      totalResults++;
      if (r.result.success) totalSuccess++;
      if (r.notAvailable) totalNotAvailable++;
    }
  }

  const outputPath = join(process.cwd(), 'agent-results.json');
  if (exportedData.metadata.experiments.length === 0) {
    throw new Error('No valid experiments to publish');
  }
  if (check) {
    const committed: ExportedData = JSON.parse(await readFile(outputPath, 'utf-8'));
    // Export time changes on every invocation, even when all measurements match.
    exportedData.metadata.exportedAt = committed.metadata.exportedAt;
    if (!isDeepStrictEqual(committed, exportedData)) {
      throw new Error('agent-results.json is out of date. Run pnpm export-results and commit it.');
    }
  } else {
    await writeFile(outputPath, JSON.stringify(exportedData, null, 2));
  }

  console.log('\n' + '-'.repeat(60));
  console.log(`${check ? 'Verified' : 'Exported to'}: ${outputPath}`);
  console.log(
    `Total: ${totalResults} | Pass: ${totalSuccess} | Fail: ${totalResults - totalSuccess - totalNotAvailable} | N/A: ${totalNotAvailable}`
  );
  console.log('-'.repeat(60));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
