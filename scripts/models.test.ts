import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  loadRegisteredModels,
  registeredAgentsMdPairs,
  registeredModelNames,
  registeredModelPricing,
} from './models.ts';

test('loads per-model metadata files into pricing, names, and AGENTS.md pairs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'next-evals-models-'));
  try {
    writeFileSync(
      join(dir, 'gpt-9.1-sol-high.json'),
      JSON.stringify({
        name: 'GPT-9.1 Sol (high)',
        pricing: { input: 2, output: 12, cacheRead: 0.2, cacheWrite: 0 },
        agentsMdPair: true,
      }),
    );
    writeFileSync(
      join(dir, 'standalone-model.json'),
      JSON.stringify({
        name: 'Standalone Model',
        pricing: null,
        agentsMdPair: false,
      }),
    );

    assert.equal(Object.keys(loadRegisteredModels(dir)).length, 2);
    assert.deepEqual(registeredModelPricing(dir), {
      'gpt-9.1-sol-high': {
        input: 2,
        output: 12,
        cacheRead: 0.2,
        cacheWrite: 0,
      },
      'standalone-model': null,
    });
    assert.deepEqual(registeredModelNames(dir), {
      'gpt-9.1-sol-high': 'GPT-9.1 Sol (high)',
      'gpt-9.1-sol-high--agents-md': 'GPT-9.1 Sol (high) + AGENTS.md',
      'standalone-model': 'Standalone Model',
    });
    assert.deepEqual(registeredAgentsMdPairs(dir), {
      'gpt-9.1-sol-high--agents-md': 'gpt-9.1-sol-high',
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('returns empty maps when the models directory does not exist yet', () => {
  const missing = join(tmpdir(), 'next-evals-missing-models-dir-does-not-exist');
  assert.deepEqual(loadRegisteredModels(missing), {});
  assert.deepEqual(registeredModelPricing(missing), {});
  assert.deepEqual(registeredModelNames(missing), {});
  assert.deepEqual(registeredAgentsMdPairs(missing), {});
});
