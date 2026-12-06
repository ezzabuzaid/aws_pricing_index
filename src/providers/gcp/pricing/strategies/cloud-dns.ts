import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { firstPricingExpression, skuTiers } from '../sku.ts';

// Cloud DNS (FA26-5236-B8B5). Two OnDemand, global SKUs:
//   ManagedZone          $/zone.month, graduated (first 25, next 9975, beyond 10000)
//   DNS Query (port 53)  $/query (priced per 1,000,000), graduated at 1B queries
//
// estimate() sums hosted zones (graduated per-zone tiers) and resolver queries
// (graduated per-query tiers) into a monthly bill.
export class CloudDnsPricing extends ServicePricingStrategy {
  readonly serviceId = 'FA26-5236-B8B5';
  readonly serviceName = 'Cloud DNS';

  // Keep SKUs that carry a usable tiered rate.
  protected isRelevant(sku: RawSku): boolean {
    const expr = firstPricingExpression(sku);
    return !!expr && (expr.tieredRates?.length ?? 0) > 0;
  }

  // spec keys (region required, rest optional):
  //   region          'global' — Cloud DNS is a global service
  //   managedZones    number of public/private hosted zones, default 0
  //   queriesMillions  monthly DNS queries in millions, default 0
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const managedZones = num(spec.managedZones);
    const queriesMillions = num(spec.queriesMillions);

    const zoneSku = this.findByDescription('ManagedZone');
    const querySku = this.findByDescription('DNS Query (port 53)');
    if (!zoneSku || !querySku) {
      throw new Error('Cloud DNS catalog is missing ManagedZone or DNS Query SKUs');
    }

    const zoneCost = graduatedCost(skuTiers(zoneSku), managedZones);
    const queries = queriesMillions * 1_000_000;
    const queryCost = graduatedCost(skuTiers(querySku), queries);

    const lines: EstimateLine[] = [
      {
        label: 'Managed zones',
        quantity: managedZones,
        unit: 'zone.mo',
        unitPriceUsd: managedZones > 0 ? zoneCost / managedZones : tierStartRate(zoneSku),
        monthlyUsd: zoneCost,
      },
      {
        label: 'DNS queries',
        quantity: queries,
        unit: 'query',
        unitPriceUsd: queries > 0 ? queryCost / queries : tierStartRate(querySku),
        monthlyUsd: queryCost,
      },
    ];

    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd: lines.reduce((sum, line) => sum + line.monthlyUsd, 0),
      lines,
      assumptions: [
        'Cloud DNS is global; region is informational only.',
        'Managed zones billed on graduated tiers: first 25, then up to 10,000, then beyond.',
        'DNS queries billed on graduated tiers: a lower rate applies beyond 1B queries/month.',
        'Excludes Cloud DNS DNSSEC, policy, and inbound/outbound forwarding endpoint charges.',
        'Defaults: managedZones=0, queriesMillions=0.',
      ],
    };
  }

  private findByDescription(description: string): RawSku | undefined {
    return this.service.skus.find((sku) => sku.description === description);
  }
}

// Cost across graduated tiers: each tier rate applies to the slice of usage within it.
function graduatedCost(
  tiers: { startUsageAmount: number; unitPriceUsd: number }[],
  amount: number,
): number {
  if (amount <= 0 || tiers.length === 0) return 0;
  const sorted = [...tiers].sort((a, b) => a.startUsageAmount - b.startUsageAmount);
  let cost = 0;
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]!.startUsageAmount;
    if (amount <= start) break;
    const next = sorted[i + 1]?.startUsageAmount ?? Infinity;
    const slice = Math.min(amount, next) - start;
    cost += slice * sorted[i]!.unitPriceUsd;
  }
  return cost;
}

function tierStartRate(sku: RawSku): number {
  const tiers = skuTiers(sku);
  const base = tiers.find((t) => t.startUsageAmount === 0) ?? tiers[0]!;
  return base?.unitPriceUsd ?? 0;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
