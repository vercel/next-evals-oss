import assert from 'node:assert/strict';
import test from 'node:test';
import {
  candidates,
  discover,
  priceChanges,
  rates,
  registration,
} from './model-freshness.mjs';

const row = {
  id: 'openai/gpt-9.1-sol',
  name: 'GPT-9.1 Sol',
  type: 'language',
  created: 1,
  released: 1794873600,
  tags: ['tool-use', 'reasoning'],
  modalities: { input: ['text', 'image'], output: ['text'] },
  context_window: 100000,
  max_tokens: 8192,
  reasoning_options: [{ type: 'effort', values: ['low', 'high'] }],
  pricing: {
    input: '0.000002',
    output: '0.000012',
    input_cache_read: '0.0000002',
  },
};

test('finds new releases, not old models, service tiers or already registered pairs', () => {
  const tag = (id) => ({ ...row, id });
  const { found, manual } = candidates(
    [
      row,
      tag(row.id + '-fast'),
      tag('unknown/new-model'),
      {
        ...row,
        id: 'openai/gpt-9-astra',
        released: 1700000000,
        created: 1794873600,
      },
      { ...row, id: 'openai/gpt-9-terra', released: 1999999999 },
      { ...row, id: 'openai/gpt-9-luna', tags: [] },
      tag('anthropic/claude-opus-9'),
    ],
    new Set(['claude-opus-9-high']),
    1796000000000,
  );
  assert.deepEqual(
    found.map((c) => c.slug),
    ['gpt-9.1-sol-high'],
  );
  assert.deepEqual(manual, ['unknown/new-model']);
  assert.deepEqual(rates(row), {
    input: 2,
    output: 12,
    cacheRead: 0.2,
    cacheWrite: 0,
  });
  assert.equal(rates({ ...row, pricing: { input: '', output: '0' } }), null);
});

test('drafts contain board metadata and two matching, standalone configs; only one writes docs', () => {
  for (const id of [
    row.id,
    'anthropic/claude-fable-9',
    'google/gemini-9-neon',
  ]) {
    const [c] = candidates([{ ...row, id }], new Set()).found;
    const files = registration(c),
      base = files['experiments/' + c.slug + '.ts'],
      docs = files['experiments/' + c.slug + '--agents-md.ts'];
    assert.equal(Object.keys(files).length, 4);
    for (const text of [base, docs]) {
      assert.match(text, /if \(!\(await isNextApp\(sandbox\)\)\) return;/);
      assert.match(text, /runs: releaseEvalRuns\(\)/);
      assert.match(text, new RegExp(c.name.replaceAll('.', '\\.')));
    }
    assert.ok(
      !base.includes('sandbox.writeFiles(') &&
        docs.includes('sandbox.writeFiles('),
    );
    assert.ok(
      files['scripts/export-results.ts'].includes(
        JSON.stringify(c.slug + '--agents-md') + ': ' + JSON.stringify(c.slug),
      ),
    );
    assert.ok(files['scripts/cost.ts'].includes(JSON.stringify(c.slug)));
    if (c.provider === 'google')
      assert.ok(
        base.includes('vercel/' + id) && base.includes('"context": 100000'),
      );
  }
});

function fixture({ open = [], closed = false, orphan = false } = {}) {
  const calls = [];
  const endpoint = (name) => async (args) => {
    calls.push([name, args]);
    switch (name) {
      case 'list':
        return { data: args.head && closed ? [{ number: 2 }] : open };
      case 'listFiles':
        return {
          data: [
            { filename: 'experiments/gpt-9.1-sol-high.ts', status: 'added' },
          ],
        };
      case 'getRef':
        if (orphan) return { data: { object: { sha: 'prior' } } };
        throw Object.assign(Error('missing'), { status: 404 });
      case 'getCommit':
        return { data: { tree: { sha: 'tree' } } };
      case 'orphanCommit':
        return {
          data: {
            committer: { login: 'github-actions[bot]' },
            commit: {
              message: 'Register gpt-9.1-sol evals',
              verification: { verified: true },
            },
          },
        };
      case 'createTree':
        return { data: { sha: 'tree2' } };
      case 'createCommit':
        return { data: { sha: 'new', verification: { verified: true } } };
      default:
        return { data: {} };
    }
  };
  const gh = {
    rest: {
      pulls: { list: endpoint('list'), listFiles: endpoint('listFiles') },
      git: {
        getRef: endpoint('getRef'),
        getCommit: endpoint('getCommit'),
        createTree: endpoint('createTree'),
        createCommit: endpoint('createCommit'),
        createRef: endpoint('createRef'),
      },
      repos: { getCommit: endpoint('orphanCommit') },
      actions: { createWorkflowDispatch: endpoint('dispatch') },
    },
    paginate: async (fn, args) => (await fn(args)).data,
  };
  const core = {
    summary: {
      addHeading() {
        return this;
      },
      addRaw() {
        return this;
      },
      async write() {},
    },
    info() {},
  };
  const context = {
    repo: { owner: 'vercel', repo: 'next-evals-oss' },
    ref: 'refs/heads/main',
    eventName: 'schedule',
    sha: 'main',
  };
  return {
    calls,
    args: {
      github: gh,
      core,
      context,
      publish: true,
      fetchCatalog: async () => [row],
    },
  };
}

test('unattended run creates one signed branch and dispatches the trusted opener, never the eval runner', async () => {
  const { args, calls } = fixture();
  await discover(args);
  assert.deepEqual(
    calls
      .filter(([n]) => n.startsWith('create') || n === 'dispatch')
      .map(([n]) => n),
    ['createTree', 'createCommit', 'createRef', 'dispatch'],
  );
  assert.deepEqual(calls.at(-1)[1].inputs, {
    branch: 'v/register-gateway-openai-gpt-9.1-sol',
  });
  assert.equal(calls.at(-1)[1].workflow_id, 'open-model-registration-pr.yml');
});
test('recover after creating a branch without overwriting; no writes on preview, closed or legacy open registrations', async () => {
  for (const [mode, options] of [
    ['orphan', { orphan: true }],
    ['closed', { closed: true }],
    ['open', { open: [{ number: 7 }] }],
    ['preview', {}],
  ]) {
    const { args, calls } = fixture(options);
    await discover({ ...args, publish: mode !== 'preview' });
    assert.deepEqual(
      calls
        .filter(([n]) => n.startsWith('create') || n === 'dispatch')
        .map(([n]) => n),
      mode === 'orphan' ? ['dispatch'] : [],
    );
  }
});
test('refuses a write-mode invocation from a PR', async () => {
  const { args, calls } = fixture();
  await assert.rejects(
    discover({
      ...args,
      context: { ...args.context, eventName: 'pull_request' },
    }),
    /trusted main/,
  );
  assert.equal(calls.length, 0);
});

test('reports changed existing rates separately from new registrations', () => {
  const previous = { input: 2, output: 12, cacheRead: 0.4, cacheWrite: 0 };
  assert.deepEqual(
    priceChanges([row], new Map([['listed', row.id]]), { listed: previous }),
    ['listed: cacheRead 0.4 → 0.2'],
  );
  assert.equal(previous.cacheRead, 0.4);
});
