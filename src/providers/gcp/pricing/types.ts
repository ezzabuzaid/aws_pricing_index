// Shared contracts for the GCP pricing semantic layer.
// Raw* types mirror the Cloud Billing Catalog API SKU shape stored in gcp/<service>.json.

export interface RawTieredRate {
  startUsageAmount?: number;
  unitPrice?: { currencyCode?: string; units?: string; nanos?: number };
}

export interface RawPricingExpression {
  usageUnit: string;
  usageUnitDescription?: string;
  displayQuantity?: number;
  baseUnit?: string;
  baseUnitConversionFactor?: number;
  tieredRates?: RawTieredRate[];
}

export interface RawPricingInfo {
  effectiveTime?: string;
  summary?: string;
  pricingExpression?: RawPricingExpression;
  currencyConversionRate?: number;
}

export interface RawSkuCategory {
  serviceDisplayName?: string;
  resourceFamily?: string;
  resourceGroup?: string;
  usageType?: string;
}

export interface RawSku {
  name?: string;
  skuId: string;
  description: string;
  category?: RawSkuCategory;
  serviceRegions?: string[];
  pricingInfo?: RawPricingInfo[];
  geoTaxonomy?: { type?: string; regions?: string[] };
}

export interface ServiceFile {
  serviceId: string;
  displayName: string;
  fetchedAt?: string;
  skuCount?: number;
  skus: RawSku[];
}

// Uniform, flattened price row produced by every strategy (Adapter target).
export interface NormalizedPrice {
  serviceId: string;
  serviceName: string;
  skuId: string;
  description: string;
  resourceFamily?: string;
  resourceGroup?: string;
  usageType?: string;
  region: string;
  usageUnit: string;
  unitPriceUsd: number;
  tiers: { startUsageAmount: number; unitPriceUsd: number }[];
  effectiveTime?: string;
  summary?: string;
  baseUnit?: string;
  baseUnitConversionFactor?: number;
  displayQuantity?: number;
  usageUnitDescription?: string;
}

export interface EstimateSpec {
  region: string;
  [key: string]: unknown;
}

export interface EstimateLine {
  label: string;
  quantity: number;
  unit: string;
  unitPriceUsd: number;
  monthlyUsd: number;
}

export interface EstimateResult {
  serviceId: string;
  serviceName: string;
  region: string;
  monthlyUsd: number;
  lines: EstimateLine[];
  assumptions: string[];
}
