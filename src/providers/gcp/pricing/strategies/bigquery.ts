import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { firstPricingExpression, skuRegions, skuTiers } from '../sku.ts';

// BigQuery pricing. All catalog SKUs are OnDemand and split across:
// storage (Active/LongTerm Logical, $/GiB.mo), on-demand query (Analysis, $/TiB scanned),
// streaming inserts ($/MiB), notebook disks, and network egress.
export class BigQueryPricing extends ServicePricingStrategy {
  readonly serviceId = '24E6-581D-38E5';
  readonly serviceName = 'BigQuery';

  // Drop the "Analysis Slots Attribution" placeholder: it carries no usable rate
  // (single $0 tier on a 'mo' unit) and would pollute the per-TiB query group.
  protected isRelevant(sku: RawSku): boolean {
    return !/slots attribution/i.test(sku.description);
  }

  // Monthly model for the on-demand BigQuery shape.
  // Spec keys (all optional except region):
  //   region            string  GCP region id, e.g. 'us-central1'
  //   activeStorageGiB  number  logical bytes in active (<=90d) storage
  //   longTermStorageGiB number logical bytes in long-term (>90d) storage
  //   queryTiB          number  bytes scanned by on-demand queries per month
  //   streamingGiB      number  data streamed via the legacy streaming API per month
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const activeStorageGiB = num(spec.activeStorageGiB);
    const longTermStorageGiB = num(spec.longTermStorageGiB);
    const queryTiB = num(spec.queryTiB);
    const streamingGiB = num(spec.streamingGiB);

    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      `Region ${region}; on-demand (per-usage) BigQuery, not capacity/slot reservations.`,
      'Storage and query rates use the marginal tier; the catalog free tier (10 GiB storage, 1 TiB query) is NOT subtracted.',
    ];

    if (activeStorageGiB > 0) {
      lines.push(
        this.usageLine('Active logical storage', activeStorageGiB, 'GiBy.mo',
          this.marginalRate('Active Logical Storage', region), assumptions),
      );
    }
    if (longTermStorageGiB > 0) {
      lines.push(
        this.usageLine('Long-term logical storage', longTermStorageGiB, 'GiBy.mo',
          this.marginalRate('Long Term Logical Storage', region), assumptions),
      );
    }
    if (queryTiB > 0) {
      lines.push(
        this.usageLine('On-demand query (analysis)', queryTiB, 'TiBy',
          this.marginalRate('Analysis', region), assumptions),
      );
    }
    if (streamingGiB > 0) {
      // Streaming inserts are priced per MiB; 1 GiB = 1024 MiB.
      const rate = this.marginalRate('Streaming Insert', region);
      const mib = streamingGiB * 1024;
      lines.push({
        label: 'Streaming inserts',
        quantity: streamingGiB,
        unit: 'GiBy',
        unitPriceUsd: rate * 1024,
        monthlyUsd: mib * rate,
      });
    }

    const monthlyUsd = lines.reduce((sum, line) => sum + line.monthlyUsd, 0);
    return { serviceId: this.serviceId, serviceName: this.serviceName, region, monthlyUsd, lines, assumptions };
  }

  private usageLine(
    label: string,
    quantity: number,
    unit: string,
    unitPriceUsd: number,
    _assumptions: string[],
  ): EstimateLine {
    return { label, quantity, unit, unitPriceUsd, monthlyUsd: quantity * unitPriceUsd };
  }

  // Per-region rate for a description prefix, using the highest-start (post-free) tier
  // so the priced rate is returned rather than the $0 free tier.
  private marginalRate(descriptionPrefix: string, region: string): number {
    const sku = this.service.skus.find(
      (s) =>
        s.description.startsWith(descriptionPrefix) &&
        firstPricingExpression(s) !== undefined &&
        skuRegions(s).includes(region),
    );
    if (!sku) {
      throw new Error(`No "${descriptionPrefix}" BigQuery SKU for region ${region}`);
    }
    const tiers = skuTiers(sku);
    return tiers.reduce((best, t) => (t.startUsageAmount >= best.startUsageAmount ? t : best), tiers[0]!).unitPriceUsd;
  }
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
