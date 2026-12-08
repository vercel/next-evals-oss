import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface RegisteredPricing {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface ModelRegistrationMetadata {
  name: string;
  pricing: RegisteredPricing | null;
  agentsMdPair?: boolean;
}

const SLUG_FILE = /^([a-z0-9][a-z0-9.-]*)\.json$/;

function isPricing(value: unknown): value is RegisteredPricing {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.input === 'number' &&
    typeof p.output === 'number' &&
    typeof p.cacheRead === 'number' &&
    typeof p.cacheWrite === 'number'
  );
}

/**
 * Loads per-model metadata files from `models/<slug>.json`.
 *
 * Storing new model metadata in per-model files avoids merge conflicts when
 * multiple automated model registration PRs are open in parallel.
 */
export function loadRegisteredModels(
  modelsDir: string = resolve('models'),
): Record<string, ModelRegistrationMetadata> {
  if (!existsSync(modelsDir)) return {};
  const loaded: Record<string, ModelRegistrationMetadata> = {};
  for (const entry of readdirSync(modelsDir).sort()) {
    const match = entry.match(SLUG_FILE);
    if (!match) continue;
    const slug = match[1];
    const filePath = join(modelsDir, entry);
    const parsed = JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error(`Invalid model metadata object in ${entry}`);
    }
    const record = parsed as Record<string, unknown>;
    if (typeof record.name !== 'string' || record.name.length === 0) {
      throw new Error(`Missing model name in ${entry}`);
    }
    if (record.pricing !== null && !isPricing(record.pricing)) {
      throw new Error(`Invalid pricing in ${entry}`);
    }
    if (
      record.agentsMdPair !== undefined &&
      typeof record.agentsMdPair !== 'boolean'
    ) {
      throw new Error(`Invalid agentsMdPair flag in ${entry}`);
    }
    loaded[slug] = {
      name: record.name,
      pricing: record.pricing,
      agentsMdPair: record.agentsMdPair ?? true,
    };
  }
  return loaded;
}

export function registeredModelPricing(
  modelsDir?: string,
): Record<string, RegisteredPricing | null> {
  const pricing: Record<string, RegisteredPricing | null> = {};
  for (const [slug, meta] of Object.entries(loadRegisteredModels(modelsDir))) {
    pricing[slug] = meta.pricing;
  }
  return pricing;
}

export function registeredModelNames(
  modelsDir?: string,
): Record<string, string> {
  const names: Record<string, string> = {};
  for (const [slug, meta] of Object.entries(loadRegisteredModels(modelsDir))) {
    names[slug] = meta.name;
    if (meta.agentsMdPair !== false) {
      names[`${slug}--agents-md`] = `${meta.name} + AGENTS.md`;
    }
  }
  return names;
}

export function registeredAgentsMdPairs(
  modelsDir?: string,
): Record<string, string> {
  const pairs: Record<string, string> = {};
  for (const [slug, meta] of Object.entries(loadRegisteredModels(modelsDir))) {
    if (meta.agentsMdPair !== false) {
      pairs[`${slug}--agents-md`] = slug;
    }
  }
  return pairs;
}
