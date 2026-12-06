import type { CanonicalProduct, FetchOptions } from './types.ts';

// A provider knows how to fetch its raw price data and adapt it to the canonical model.
export interface PricingProvider {
  readonly id: string;
  readonly displayName: string;
  readonly viewsSql?: string;
  fetch(opts: FetchOptions): Promise<void>;
  normalize(opts: FetchOptions): AsyncIterable<CanonicalProduct>;
}
