import type { ServiceFile, RawSku, NormalizedPrice, EstimateSpec, EstimateResult } from './types.ts';
import { skuPricingMeta, skuRegions, skuTiers, skuUnitPriceUsd, skuUsageUnit } from './sku.ts';

// Strategy + Template Method base for per-service pricing.
// Subclasses encapsulate one GCP service's pricing logic by overriding the hooks below.
export abstract class ServicePricingStrategy {
  abstract readonly serviceId: string;
  abstract readonly serviceName: string;

  protected readonly service: ServiceFile;

  constructor(service: ServiceFile) {
    this.service = service;
  }

  // Template Method: flatten every relevant SKU into uniform rows, exploded by region.
  normalize(): NormalizedPrice[] {
    const rows: NormalizedPrice[] = [];
    for (const sku of this.service.skus) {
      if (!this.isRelevant(sku)) continue;
      const meta = skuPricingMeta(sku);
      const regions = skuRegions(sku);
      const targets = regions.length > 0 ? regions : ['global'];
      for (const region of targets) {
        rows.push({
          serviceId: this.service.serviceId,
          serviceName: this.service.displayName,
          skuId: sku.skuId,
          description: sku.description,
          resourceFamily: sku.category?.resourceFamily,
          resourceGroup: sku.category?.resourceGroup,
          usageType: sku.category?.usageType,
          region,
          usageUnit: skuUsageUnit(sku),
          unitPriceUsd: skuUnitPriceUsd(sku),
          tiers: skuTiers(sku),
          ...meta,
        });
      }
    }
    return rows;
  }

  // Hook: which SKUs this service exposes. Default keeps all; subclasses narrow/label.
  protected isRelevant(_sku: RawSku): boolean {
    return true;
  }

  // Strategy: service-specific monthly cost model. Default: unsupported.
  estimate(_spec: EstimateSpec): EstimateResult {
    throw new Error(`estimate() not implemented for ${this.serviceName}`);
  }

  // Convenience: find the cheapest OnDemand SKU matching a description substring in a region.
  protected findOnDemand(descriptionIncludes: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        sku.category?.usageType === 'OnDemand' &&
        sku.description.includes(descriptionIncludes) &&
        skuRegions(sku).includes(region),
    );
  }
}
