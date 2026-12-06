import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PricingProvider } from '../../core/interfaces.ts';
import { fetchGcpCatalog } from './fetcher.ts';
import { gcpNormalize } from './adapter.ts';

const viewsSql = readFileSync(join(import.meta.dirname, 'views.sql'), 'utf8');

export const GcpProvider: PricingProvider = {
  id: 'gcp',
  displayName: 'Google Cloud',
  viewsSql,
  fetch: (opts) => fetchGcpCatalog(opts),
  normalize: (opts) => gcpNormalize(join(opts.dataDir, 'gcp')),
};
