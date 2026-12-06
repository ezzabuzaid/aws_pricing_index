// Adapter helpers: read a raw Cloud Billing Catalog SKU into normalized primitives.
import type { RawSku, RawTieredRate } from './types.ts';

export const HOURS_PER_MONTH = 730;

export function tierUsd(rate: RawTieredRate): number {
  const price = rate.unitPrice ?? {};
  return Number(price.units ?? 0) + (price.nanos ?? 0) / 1e9;
}

export function firstPricingExpression(sku: RawSku) {
  return sku.pricingInfo?.[0]?.pricingExpression;
}

export function skuUsageUnit(sku: RawSku): string {
  return firstPricingExpression(sku)?.usageUnit ?? '';
}

export function skuRegions(sku: RawSku): string[] {
  return sku.serviceRegions ?? sku.geoTaxonomy?.regions ?? [];
}

export function skuTiers(sku: RawSku): { startUsageAmount: number; unitPriceUsd: number }[] {
  return (firstPricingExpression(sku)?.tieredRates ?? []).map((tier) => ({
    startUsageAmount: tier.startUsageAmount ?? 0,
    unitPriceUsd: tierUsd(tier),
  }));
}

// Base (start=0) rate when present, otherwise the marginal tier.
export function skuUnitPriceUsd(sku: RawSku): number {
  const tiers = skuTiers(sku);
  if (tiers.length === 0) return 0;
  const base = tiers.find((t) => t.startUsageAmount === 0) ?? tiers[tiers.length - 1]!;
  return base.unitPriceUsd;
}

export function skuUsageType(sku: RawSku): string | undefined {
  return sku.category?.usageType;
}

// Source pricing metadata the flat NormalizedPrice would otherwise drop: price vintage, and the
// unit-conversion block (baseUnit differs from usageUnit on most SKUs; displayQuantity is the
// per-N scaling for e.g. per-million-token pricing).
export interface SkuPricingMeta {
  effectiveTime?: string;
  summary?: string;
  baseUnit?: string;
  baseUnitConversionFactor?: number;
  displayQuantity?: number;
  usageUnitDescription?: string;
}

export function skuPricingMeta(sku: RawSku): SkuPricingMeta {
  const info = sku.pricingInfo?.[0];
  const expr = info?.pricingExpression;
  return {
    effectiveTime: info?.effectiveTime,
    summary: info?.summary,
    baseUnit: expr?.baseUnit,
    baseUnitConversionFactor: expr?.baseUnitConversionFactor,
    displayQuantity: expr?.displayQuantity,
    usageUnitDescription: expr?.usageUnitDescription,
  };
}
