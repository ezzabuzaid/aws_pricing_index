import { ServicePricingStrategy } from '../strategy.ts';
import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { firstPricingExpression, skuTiers, skuUsageUnit } from '../sku.ts';

// Secret Manager is usage-metered: three OnDemand SKUs replicated across regions -
// active secret version storage ($/version-month), secret access operations
// ($/operation) and secret rotation operations ($/rotation). Each SKU carries a real
// tiered schedule with a free allotment, so the monthly model sums each metered
// dimension priced through its own tiers.
export class SecretManagerPricing extends ServicePricingStrategy {
  readonly serviceId = 'EE82-7A5E-871C';
  readonly serviceName = 'Secret Manager';

  // Every SKU is a billable OnDemand Secret Manager SKU; keep any with a pricing expression.
  protected isRelevant(sku: RawSku): boolean {
    return firstPricingExpression(sku) !== undefined;
  }

  // Spec keys (all optional except region):
  //   region: string (Secret Manager pricing is uniform across regions; echoed for reporting)
  //   activeSecretVersions: active secret versions stored for the month -> "Secret version replica storage"
  //   accessOperations: secret access (read) operations per month -> "Secret access operations"
  //   rotationOperations: secret rotation operations per month -> "Secret rotate operations"
  estimate(spec: EstimateSpec): EstimateResult {
    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      'Secret Manager pricing is uniform across regions; the region field is for reporting only.',
      'Each dimension is priced through its actual tiered schedule (free allotments applied first).',
      'Storage is billed per active secret version replica per month.',
    ];

    const dimensions: { key: string; description: string; label: string }[] = [
      { key: 'activeSecretVersions', description: 'Secret version replica storage', label: 'Active secret version storage' },
      { key: 'accessOperations', description: 'Secret access operations', label: 'Secret access operations' },
      { key: 'rotationOperations', description: 'Secret rotate operations', label: 'Secret rotation operations' },
    ];

    for (const dim of dimensions) {
      const quantity = Number(spec[dim.key] ?? 0);
      if (quantity <= 0) continue;

      const sku = this.service.skus.find((s) => s.description === dim.description);
      if (!sku) {
        assumptions.push(`No SKU found for "${dim.description}"; skipped.`);
        continue;
      }

      const { cost, effectiveRate } = this.priceTiered(sku, quantity);
      lines.push({
        label: dim.label,
        quantity,
        unit: skuUsageUnit(sku) || 'count',
        unitPriceUsd: effectiveRate,
        monthlyUsd: cost,
      });
    }

    if (lines.length === 0) {
      assumptions.push('No usage dimensions supplied; provide e.g. activeSecretVersions to get a non-zero estimate.');
    }

    const monthlyUsd = lines.reduce((sum, l) => sum + l.monthlyUsd, 0);

    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region: spec.region,
      monthlyUsd,
      lines,
      assumptions,
    };
  }

  // Apply a SKU's graduated tier schedule to a usage quantity.
  private priceTiered(sku: RawSku, quantity: number): { cost: number; effectiveRate: number } {
    const tiers = skuTiers(sku).slice().sort((a, b) => a.startUsageAmount - b.startUsageAmount);
    if (tiers.length === 0) return { cost: 0, effectiveRate: 0 };

    let cost = 0;
    for (let i = 0; i < tiers.length; i++) {
      const start = tiers[i]!.startUsageAmount;
      if (quantity <= start) break;
      const next = i + 1 < tiers.length ? tiers[i + 1]!.startUsageAmount : Infinity;
      const usageInTier = Math.min(quantity, next) - start;
      cost += usageInTier * tiers[i]!.unitPriceUsd;
    }
    return { cost, effectiveRate: quantity > 0 ? cost / quantity : 0 };
  }
}
