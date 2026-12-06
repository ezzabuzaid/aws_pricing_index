import type { PricingProvider } from './interfaces.ts';
import type { FetchOptions, IndexStats } from './types.ts';
import type { SqliteIndexer } from './indexer.ts';

export type PipelineAction = 'fetch' | 'index';

export async function runPipeline(
  provider: PricingProvider,
  opts: FetchOptions,
  indexer: SqliteIndexer,
  actions: PipelineAction[],
): Promise<IndexStats | null> {
  if (actions.includes('fetch')) await provider.fetch(opts);
  if (actions.includes('index')) return indexer.index(provider.normalize(opts));
  return null;
}
