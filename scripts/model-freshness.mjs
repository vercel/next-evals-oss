// Discovery only: no provider credentials, package installation or model calls.
import { readFileSync, readdirSync } from 'node:fs';
import { MODEL_PRICING } from './cost.ts';

export const catalogUrl = 'https://ai-gateway.vercel.sh/v1/models';
// Backfill from the last successful batch of registrations. A fixed floor avoids
// losing a release if the scheduler stops for longer than a rolling window.
const since = Date.parse('2026-11-02T00:00:00Z') / 1000;
const supported =
  /^(?:anthropic\/claude-(?:fable|opus|sonnet|haiku)-[\d.]+|openai\/gpt-[\d.]+(?:-(?:astra|sol|terra|luna|codex|pro))?|google\/gemini-[\d.]+-(?:[a-z]+)(?:-preview)?|moonshotai\/kimi-k[\d.]+(?:-pro|-code)?|zai\/glm-[\d.]+|xai\/grok-[\d.]+|minimax\/minimax-m[\d.]+(?:-flash)?|mistral\/mistral-large-[\d.]+)$/;
const excluded =
  /(?:^|-)(?:live|audio|image|embedding|tts|robotics|batch|fast|latest)(?:-|$)/;
const read = (path) => readFileSync(path, 'utf8');
const quote = JSON.stringify;
const priceKeys = {
  input: 'input',
  output: 'output',
  cacheRead: 'input_cache_read',
  cacheWrite: 'input_cache_write',
};

export function rates(row) {
  const result = {};
  for (const [key, source] of Object.entries(priceKeys)) {
    const value = row.pricing?.[source];
    if (value == null && key.startsWith('cache')) {
      result[key] = 0;
      continue;
    }
    if (
      !['number', 'string'].includes(typeof value) ||
      !/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(String(value))
    )
      return null;
    const perMillion = Number(value) * 1e6;
    if (!Number.isFinite(perMillion)) return null;
    result[key] = Number(perMillion.toPrecision(12));
  }
  return result;
}

function registrations() {
  const out = new Map();
  for (const file of readdirSync('experiments').filter(
    (f) => f.endsWith('.ts') && !f.endsWith('--agents-md.ts'),
  )) {
    const config = read('experiments/' + file);
    const model = /^\s*model:\s*['"]([^'"]+)['"]/m
      .exec(config)?.[1]
      ?.replace(/^vercel\//, '')
      .split('?')[0];
    out.set(
      file.slice(0, -3),
      model?.startsWith('claude-') ? 'anthropic/' + model : model,
    );
  }
  return out;
}

export function priceChanges(rows, registered, prices) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const changes = [];
  for (const [slug, id] of registered) {
    const row = byId.get(id),
      previous = prices[slug];
    const current = row && rates(row);
    if (!previous || !current) continue;
    const changed = Object.keys(current).filter(
      (key) => current[key] !== previous[key],
    );
    if (changed.length)
      changes.push(
        slug +
          ': ' +
          changed
            .map((key) => key + ' ' + previous[key] + ' → ' + current[key])
            .join(', '),
      );
  }
  return changes;
}

export function candidates(rows, known, now = Date.now()) {
  if (!Array.isArray(rows) || !rows.length)
    throw Error('Missing Gateway catalog');
  const found = [],
    manual = [];
  for (const row of rows) {
    if (
      row.type !== 'language' ||
      !row.tags?.includes('tool-use') ||
      !row.modalities?.output?.includes('text') ||
      !Number.isSafeInteger(row.released) ||
      row.released < since ||
      row.released > now / 1000 ||
      !/^[a-z0-9.-]+\/[a-z0-9][a-z0-9.-]{0,85}$/.test(row.id)
    )
      continue;
    const [provider, name] = row.id.split('/');
    if (excluded.test(name) || known.has(row.id) || known.has(name)) continue;
    const high =
      ['anthropic', 'openai'].includes(provider) &&
      row.reasoning_options?.some(
        (opt) => opt.type === 'effort' && opt.values?.includes('high'),
      );
    const slug = name + (high ? '-high' : '');
    if (known.has(slug)) continue;
    if (
      !supported.test(row.id) ||
      !rates(row) ||
      !Number.isSafeInteger(row.context_window) ||
      row.context_window <= 0 ||
      !Number.isSafeInteger(row.max_tokens) ||
      row.max_tokens <= 0 ||
      !row.modalities?.input?.includes('text')
    ) {
      manual.push(row.id);
      continue;
    }
    found.push({
      row,
      provider,
      name,
      slug,
      high: Boolean(high),
      branch: 'v/register-gateway-' + provider + '-' + name,
    });
  }
  return {
    found: found.sort(
      (a, b) =>
        a.row.released - b.row.released || a.row.id.localeCompare(b.row.id),
    ),
    manual,
  };
}

function insert(text, marker, lines) {
  if (text.split(marker).length !== 2)
    throw Error('Could not locate unique registration table: ' + marker);
  return text.replace(marker, () => marker + '\n' + lines.join('\n'));
}

export function registration({ row, name, slug, provider, high }) {
  // Only constrained catalog values become code; free-form descriptions never do.
  const label =
    typeof row.name === 'string' &&
    /^[\p{L}\p{N} .()+:/_-]{1,100}$/u.test(row.name)
      ? row.name
      : name;
  const display = label + (high ? ' (high)' : '');
  const native = provider === 'anthropic' || provider === 'openai';
  const harness =
    provider === 'anthropic'
      ? 'claude-code'
      : provider === 'openai'
        ? 'codex'
        : 'opencode';
  const model =
    provider === 'anthropic'
      ? name
      : provider === 'openai'
        ? row.id + (high ? '?reasoningEffort=high' : '')
        : 'vercel/' + row.id;
  const options =
    provider === 'anthropic'
      ? {
          cliPackage: '@anthropic-ai/claude-code@next',
          ...(high ? { effort: 'high' } : {}),
        }
      : native
        ? null
        : {
            binaryUrl: /binaryUrl:\s*'([^']+)'/.exec(
              read('experiments/gemini-4-argon.ts'),
            )?.[1],
            extraProviders: {
              vercel: {
                models: {
                  [row.id]: {
                    name: label,
                    reasoning: row.tags.includes('reasoning'),
                    tool_call: true,
                    temperature: row.temperature === true,
                    attachment: row.modalities.input.some((m) =>
                      ['image', 'pdf', 'video', 'audio'].includes(m),
                    ),
                    modalities: {
                      input: row.modalities.input.filter((m) =>
                        ['text', 'image', 'pdf', 'video', 'audio'].includes(m),
                      ),
                      output: ['text'],
                    },
                    limit: {
                      context: row.context_window,
                      output: row.max_tokens,
                    },
                    cost: { input: 0, output: 0, cache_read: 0 },
                  },
                },
              },
            },
          };
  if (!native && !options.binaryUrl) throw Error('OpenCode pin missing');
  const files = {};
  for (const suffix of ['', '--agents-md']) {
    // Copy the canonical setup, including the empty-fixture guard and docs pointer.
    const template = read('experiments/gpt-6-sol-high' + suffix + '.ts');
    const at = template.indexOf('  scripts:'),
      start = template.indexOf('  agent:');
    if (start < 0 || at <= start) throw Error('Missing experiment setup');
    files['experiments/' + slug + suffix + '.ts'] =
      template.slice(0, start) +
      '  agent: ' +
      quote('vercel-ai-gateway/' + harness) +
      ',\n  evals: process.env.EVAL_FILTER ?? "*",\n  model: ' +
      quote(model) +
      ',\n' +
      (options
        ? '  agentOptions: ' +
          JSON.stringify(options, null, 2).replaceAll('\n', '\n  ') +
          ',\n'
        : '') +
      template
        .slice(at)
        .replace('timeout: 1200', 'timeout: ' + (native ? 1200 : 2400));
  }
  const exporter = 'scripts/export-results.ts',
    costs = 'scripts/cost.ts';
  files[exporter] = insert(
    insert(
      read(exporter),
      'const AGENTS_MD_PAIRS: Record<string, string> = {',
      ['  ' + quote(slug + '--agents-md') + ': ' + quote(slug) + ','],
    ),
    'const MODEL_NAMES: Record<string, string> = {',
    [
      '  ' + quote(slug) + ': ' + quote(display) + ',',
      '  ' +
        quote(slug + '--agents-md') +
        ': ' +
        quote(display + ' + AGENTS.md') +
        ',',
    ],
  );
  files[costs] = insert(
    read(costs),
    'export const MODEL_PRICING: Record<string, Pricing | null> = {',
    ['  ' + quote(slug) + ': ' + JSON.stringify(rates(row)) + ','],
  );
  return files;
}

export async function discover({
  github,
  context,
  core,
  publish,
  fetchCatalog = async () => {
    const response = await fetch(catalogUrl, {
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok)
      throw Error('Gateway catalog returned ' + response.status);
    return (await response.json()).data;
  },
}) {
  const { owner, repo } = context.repo,
    api = github.rest,
    coords = { owner, repo };
  if (
    publish &&
    (owner !== 'vercel' ||
      repo !== 'next-evals-oss' ||
      context.ref !== 'refs/heads/main' ||
      !['schedule', 'workflow_dispatch'].includes(context.eventName))
  )
    throw Error('Write mode requires trusted main');
  const registered = registrations();
  const known = new Set([...registered.keys(), ...registered.values()]);
  const open = await github.paginate(api.pulls.list, {
    ...coords,
    state: 'open',
    base: 'main',
    per_page: 100,
  });
  for (const pr of open) {
    const changes = await github.paginate(api.pulls.listFiles, {
      ...coords,
      pull_number: pr.number,
      per_page: 100,
    });
    for (const file of changes) {
      const match = /^experiments\/([a-z0-9.-]+)\.ts$/.exec(file.filename);
      if (match && file.status === 'added') {
        known.add(match[1]);
        known.add(match[1].replace(/-(?:high|xhigh|max|ultra|opencode)$/, ''));
      }
    }
  }
  const catalog = await fetchCatalog();
  const { found, manual } = candidates(catalog, known);
  const changed = priceChanges(catalog, registered, MODEL_PRICING);
  const pending = [];
  for (const c of found) {
    // A closed registration under our stable branch is a decision, even after
    // its branch was deleted. Never create a replacement or overwrite edits.
    const history = await api.pulls.list({
      ...coords,
      head: owner + ':' + c.branch,
      state: 'all',
      per_page: 1,
    });
    if (!history.data.length) pending.push(c);
  }
  core.summary
    .addHeading('New model registrations')
    .addRaw(pending.map((c) => c.row.id).join(', ') || 'No new registrations.');
  if (manual.length)
    core.summary
      .addHeading('Other new catalog entries for manual review')
      .addRaw(manual.join(', '));
  if (changed.length)
    core.summary
      .addHeading('Existing rates to review (USD per million tokens)')
      .addList(changed);
  await core.summary.write();
  for (const c of pending.slice(0, 3)) {
    const files = registration(c);
    core.info(
      (publish ? 'Registering ' : 'Would register ') +
        c.row.id +
        ': ' +
        Object.keys(files).join(', '),
    );
    if (!publish) continue;
    const message = 'Register ' + c.name + ' evals';
    let existing;
    try {
      existing = (await api.git.getRef({ ...coords, ref: 'heads/' + c.branch }))
        .data;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    if (!existing) {
      const base = (
        await api.git.getCommit({ ...coords, commit_sha: context.sha })
      ).data;
      const tree = await api.git.createTree({
        ...coords,
        base_tree: base.tree.sha,
        tree: Object.entries(files).map(([path, content]) => ({
          path,
          content,
          mode: '100644',
          type: 'blob',
        })),
      });
      const commit = await api.git.createCommit({
        ...coords,
        message,
        tree: tree.data.sha,
        parents: [context.sha],
      });
      if (!commit.data.verification?.verified)
        throw Error('GitHub did not verify the registration commit');
      await api.git.createRef({
        ...coords,
        ref: 'refs/heads/' + c.branch,
        sha: commit.data.sha,
      });
    } else {
      const saved = (
        await api.repos.getCommit({ ...coords, ref: existing.object.sha })
      ).data;
      if (
        saved.commit.message !== message ||
        saved.committer?.login !== 'github-actions[bot]' ||
        !saved.commit.verification?.verified
      )
        throw Error('Existing branch needs maintainer review: ' + c.branch);
    }
    // A push made with GITHUB_TOKEN does not fire the RoboEve push detector.
    // Dispatch the existing main-only opener, which enforces approvals downstream.
    await api.actions.createWorkflowDispatch({
      ...coords,
      workflow_id: 'open-model-registration-pr.yml',
      ref: 'main',
      inputs: { branch: c.branch },
    });
  }
}
