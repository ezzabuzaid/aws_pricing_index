import { allStrategies } from './pricing/registry.ts';
import type { NormalizedPrice } from './pricing/types.ts';
import type { CanonicalProduct } from '../../core/types.ts';
import { CATEGORY_BY_SERVICE_ID } from './services.ts';

// SKU-level pricing metadata (same across the SKU's regions) preserved in price.termAttributesJson.
function pricingMeta(row: NormalizedPrice): Record<string, string> | undefined {
  const meta: Record<string, string> = {};
  if (row.baseUnit) meta.baseUnit = row.baseUnit;
  if (row.baseUnitConversionFactor != null) meta.baseUnitConversionFactor = String(row.baseUnitConversionFactor);
  if (row.displayQuantity != null) meta.displayQuantity = String(row.displayQuantity);
  if (row.usageUnitDescription) meta.usageUnitDescription = row.usageUnitDescription;
  if (row.summary) meta.summary = row.summary;
  return Object.keys(meta).length ? meta : undefined;
}

// One CanonicalProduct per SKU; the SKU's per-region rows become its prices.
function toCanonical(rows: NormalizedPrice[]): CanonicalProduct {
  const first = rows[0]!;
  return {
    sku: first.skuId,
    serviceCode: first.serviceId,
    serviceDisplayName: first.serviceName,
    productFamily: first.resourceFamily ?? null,
    description: first.description,
    category: CATEGORY_BY_SERVICE_ID[first.serviceId] ?? 'other',
    attributes: [
      { name: 'resourceFamily', value: first.resourceFamily ?? '', dataType: 'string' },
      { name: 'resourceGroup', value: first.resourceGroup ?? '', dataType: 'string' },
      { name: 'usageType', value: first.usageType ?? '', dataType: 'string' },
    ].filter((attribute) => attribute.value),
    prices: rows.map((row) => ({
      regionCode: row.region,
      termType: row.usageType ?? 'OnDemand',
      offerTermCode: row.skuId,
      rateCode: `${row.skuId}-${row.region}`,
      description: row.description,
      beginRange: null,
      endRange: null,
      unit: row.usageUnit,
      pricePerUnit: row.unitPriceUsd,
      currency: 'USD',
      effectiveDate: row.effectiveTime ?? null,
      tiers: row.tiers,
      termAttributes: pricingMeta(row),
    })),
  };
}

export function groupRowsToProducts(rows: Iterable<NormalizedPrice>): CanonicalProduct[] {
  const bySku = new Map<string, NormalizedPrice[]>();
  for (const row of rows) {
    const list = bySku.get(row.skuId);
    if (list) list.push(row);
    else bySku.set(row.skuId, [row]);
  }
  return [...bySku.values()].map(toCanonical);
}

export async function* gcpNormalize(gcpDir: string): AsyncIterable<CanonicalProduct> {
  for (const strategy of allStrategies(gcpDir)) {
    for (const product of groupRowsToProducts(strategy.normalize())) yield product;
  }
}
