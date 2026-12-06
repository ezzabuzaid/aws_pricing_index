import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { cancel, confirm, intro, isCancel, outro, select } from '@clack/prompts';
import { SqliteIndexer } from '../core/indexer.ts';
import { runPipeline, type PipelineAction } from '../core/pipeline.ts';
import { registry } from './providers.ts';

const ACTIONS = ['all', 'fetch', 'index'];

function actionsFor(action: string): PipelineAction[] {
  if (action === 'fetch') return ['fetch'];
  if (action === 'index') return ['index'];
  return ['fetch', 'index'];
}

function dbPathFor(id: string): string {
  return join(process.cwd(), `${id}_pricing.sqlite`);
}

async function run(providerId: string, action: string, scope: string | undefined): Promise<void> {
  const provider = registry.get(providerId);
  const indexer = new SqliteIndexer(dbPathFor(providerId), provider.viewsSql);
  const stats = await runPipeline(provider, { dataDir: process.cwd(), scope }, indexer, actionsFor(action));
  if (stats) {
    console.log(`Index built: ${dbPathFor(providerId)} — ${stats.products.toLocaleString()} products, ${stats.prices.toLocaleString()} prices`);
  }
}

const USAGE = `cloud pricing — ingestion & indexing

Interactive:     node src/cli/ingest.ts
Non-interactive: node src/cli/ingest.ts --provider <id> --action <all|fetch|index> [options]

Providers: ${registry.ids().join(', ')}
Options:
  -p, --provider   ${registry.ids().join(' | ')}
  -a, --action     all | fetch | index   (default all)
      --scope      provider-specific: gcp = all | <serviceId,…>; aws = all | <region,…>
  -y, --yes        run without the confirm step
      --dry-run    print the plan and exit
  -h, --help       show this help`;

function fail(message: string): never {
  console.error(`error: ${message}\n\n${USAGE}`);
  process.exit(2);
}

const { values } = parseArgs({
  options: {
    provider: { type: 'string', short: 'p' },
    action: { type: 'string', short: 'a' },
    scope: { type: 'string' },
    yes: { type: 'boolean', short: 'y' },
    'dry-run': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

const flagDriven = Boolean(values.provider || values.action || values.scope || values['dry-run']);

if (flagDriven) {
  const provider = values.provider;
  const action = values.action ?? 'all';
  if (!provider || !registry.has(provider)) fail(`--provider must be one of ${registry.ids().join(', ')}`);
  if (!ACTIONS.includes(action)) fail(`--action must be one of ${ACTIONS.join(', ')}`);

  console.log(`plan (${provider}, ${action}${values.scope ? `, scope=${values.scope}` : ''}): ${actionsFor(action).join(' + ')}`);
  if (values['dry-run']) process.exit(0);

  try {
    await run(provider, action, values.scope);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
} else {
  if (!process.stdin.isTTY) fail('no TTY — pass --provider and --action for non-interactive use (see --help)');

  const need = <T>(value: T | symbol): T => {
    if (isCancel(value)) {
      cancel('Cancelled.');
      process.exit(0);
    }
    return value as T;
  };

  intro('cloud pricing — ingestion & indexing');

  const provider = need(
    await select({ message: 'Which provider?', options: registry.all().map((p) => ({ value: p.id, label: p.displayName })) }),
  );
  const action = need(
    await select({
      message: 'What to run?',
      options: [
        { value: 'all', label: 'Full pipeline', hint: 'fetch + index' },
        { value: 'fetch', label: 'Fetch only', hint: 'download raw prices' },
        { value: 'index', label: 'Index only', hint: 'build DB from existing raw data' },
      ],
    }),
  );

  let scope: string | undefined;
  if (action !== 'index') {
    const choice = need(
      await select({
        message: 'Scope?',
        options: [
          { value: '', label: 'Curated default' },
          { value: 'all', label: 'All', hint: 'everything (large/slow)' },
        ],
      }),
    );
    scope = choice || undefined;
  }

  const proceed = need(await confirm({ message: `Run ${action} for ${provider}${scope ? ` (scope=${scope})` : ''}?` }));
  if (!proceed) {
    cancel('Nothing run.');
    process.exit(0);
  }

  try {
    await run(provider, action, scope);
    outro('Done.');
  } catch (error) {
    cancel(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
