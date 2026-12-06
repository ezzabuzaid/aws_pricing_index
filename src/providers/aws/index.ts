import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PricingProvider } from '../../core/interfaces.ts';
import { fetchAwsPricing } from './fetcher.ts';
import { awsNormalize } from './adapter.ts';

const viewsSql = readFileSync(join(import.meta.dirname, 'views.sql'), 'utf8');

export const AwsProvider: PricingProvider = {
  id: 'aws',
  displayName: 'Amazon Web Services',
  viewsSql,
  fetch: (opts) => fetchAwsPricing(opts),
  normalize: (opts) => awsNormalize(join(opts.dataDir, 'aws'), opts.scope),
};
