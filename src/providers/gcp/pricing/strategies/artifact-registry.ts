import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { skuRegions, skuTiers, skuUsageUnit } from '../sku.ts';

// Artifact Registry pricing. The catalog publishes one global tiered Storage SKU
// ($/GiB.mo, first 0.5 GiB free) plus a large set of network egress SKUs
// (internet/inter-region/peering, $/GiB). All SKUs are OnDemand; none are noise,
// so every SKU with a usable pricing expression is kept.
export class ArtifactRegistryPricing extends ServicePricingStrategy {
  readonly serviceId = '149C-F9EC-3994';
  readonly serviceName = 'Artifact Registry';

  protected isRelevant(sku: RawSku): boolean {
    return skuTiers(sku).length > 0;
  }

  // Monthly model: stored artifact data + (optional) internet egress when pulled.
  // Spec keys (region required, rest optional):
  //   region            string  GCP region id, e.g. 'us-central1' (egress SKU is region-keyed)
  //   storageGiB        number  artifacts stored, GiB-month (default 0)
  //   internetEgressGiB number  data pulled to the internet per month, GiB (default 0)
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const storageGiB = num(spec.storageGiB);
    const internetEgressGiB = num(spec.internetEgressGiB);

    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      `Region ${region}; OnDemand Artifact Registry usage.`,
    ];

    const storageSku = this.service.skus.find((s) => s.description === 'Artifact Registry Storage');
    if (!storageSku) {
      throw new Error('Artifact Registry Storage SKU not found');
    }
    if (storageGiB > 0) {
      lines.push(tieredLine('Storage', storageSku, storageGiB));
      assumptions.push('Storage billed per GiB-month; first 0.5 GiB/month is free.');
    } else {
      assumptions.push('Storage not modeled (storageGiB = 0).');
    }

    if (internetEgressGiB > 0) {
      const egressSku = this.findInternetEgress(region);
      if (egressSku) {
        lines.push(tieredLine('Internet egress', egressSku, internetEgressGiB));
        assumptions.push(
          `Internet egress priced by "${egressSku.description}"; tiered $/GiB (cheaper past 10 TiB and 150 TiB).`,
        );
      } else {
        assumptions.push(`No internet-egress SKU resolved for region ${region}; egress excluded.`);
      }
    } else {
      assumptions.push('Internet egress not modeled (internetEgressGiB = 0).');
    }

    assumptions.push('Inter-region, peering and load-balancing egress not modeled.');

    const monthlyUsd = lines.reduce((sum, l) => sum + l.monthlyUsd, 0);
    return { serviceId: this.serviceId, serviceName: this.serviceName, region, monthlyUsd, lines, assumptions };
  }

  // Internet-egress SKUs name the source continent; some are global, some region-keyed.
  // Prefer a SKU that explicitly serves this region, then fall back to a global one.
  private findInternetEgress(region: string): RawSku | undefined {
    const internet = this.service.skus.filter((s) => /Internet Egress/i.test(s.description));
    return (
      internet.find((s) => skuRegions(s).includes(region)) ??
      internet.find((s) => skuRegions(s).includes('global'))
    );
  }
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

// Cost a usage volume across a SKU's tiers (free allowance first, then marginal rates).
function tieredLine(label: string, sku: RawSku, quantity: number): EstimateLine {
  const tiers = skuTiers(sku).sort((a, b) => a.startUsageAmount - b.startUsageAmount);
  let monthly = 0;
  for (let i = 0; i < tiers.length; i++) {
    const start = tiers[i]!.startUsageAmount;
    const end = i + 1 < tiers.length ? tiers[i + 1]!.startUsageAmount : Infinity;
    if (quantity <= start) break;
    const inTier = Math.min(quantity, end) - start;
    monthly += inTier * tiers[i]!.unitPriceUsd;
  }
  const marginal = tiers[tiers.length - 1]?.unitPriceUsd ?? 0;
  return { label, quantity, unit: skuUsageUnit(sku), unitPriceUsd: marginal, monthlyUsd: monthly };
}
