// Canonical pricing model — every provider's adapter normalizes into these shapes.

export interface CanonicalAttribute {
  name: string;
  value: string;
  dataType: string;
}

export interface CanonicalTier {
  startUsageAmount: number;
  unitPriceUsd: number;
}

export interface CanonicalPrice {
  regionCode: string;
  termType: string;
  offerTermCode: string;
  rateCode: string;
  description: string | null;
  beginRange: string | null;
  endRange: string | null;
  unit: string;
  pricePerUnit: number | null;
  currency: string;
  effectiveDate: string | null;
  tiers?: CanonicalTier[];
  termAttributes?: Record<string, string>;
}

export type CanonicalCategory =
  | 'compute'
  | 'serverless'
  | 'database'
  | 'storage'
  | 'network'
  | 'messaging'
  | 'security'
  | 'observability'
  | 'devtools'
  | 'ai'
  | 'other';

export interface CanonicalProduct {
  sku: string;
  serviceCode: string;
  serviceDisplayName: string;
  productFamily: string | null;
  description: string | null;
  category?: CanonicalCategory;
  vcpu?: number | null;
  memoryGb?: number | null;
  attributes: CanonicalAttribute[];
  prices: CanonicalPrice[];
}

export interface FetchOptions {
  dataDir: string;
  scope?: string;
  dryRun?: boolean;
}

export interface IndexStats {
  products: number;
  attributes: number;
  prices: number;
}
