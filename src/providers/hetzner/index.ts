import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PricingProvider } from '../../core/interfaces.ts';
import { fetchHetznerPricing } from './fetcher.ts';
import { hetznerNormalize } from './adapter.ts';

const viewsSql = readFileSync(join(import.meta.dirname, 'views.sql'), 'utf8');

export const HetznerProvider: PricingProvider = {
  id: 'hetzner',
  displayName: 'Hetzner Cloud',
  viewsSql,
  fetch: (opts) => fetchHetznerPricing(opts),
  normalize: (opts) => hetznerNormalize(join(opts.dataDir, 'hetzner')),
};
