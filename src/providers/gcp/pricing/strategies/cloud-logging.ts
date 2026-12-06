import { ServicePricingStrategy } from '../strategy.ts';
import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { skuTiers, skuUnitPriceUsd } from '../sku.ts';

// Cloud Logging bills on log volume: ingestion into _Default/log buckets ("Log Storage"),
// ingestion via sinks to other buckets ("Vended Logs Storage"), and retention beyond
// the free window ("Log Retention"). All three live in resourceGroup "Logs".
export class CloudLoggingPricing extends ServicePricingStrategy {
  readonly serviceId = '5490-F7B7-8DF6';
  readonly serviceName = 'Cloud Logging';

  private static readonly FREE_INGEST_GIB = 50;

  protected isRelevant(sku: RawSku): boolean {
    return sku.category?.resourceGroup === 'Logs';
  }

  // Monthly model. Spec keys (besides region):
  //   ingestionGib   GiB ingested into log buckets this month (default 0)
  //   vendedGib      GiB ingested via sinks / vended logs (default 0)
  //   retainedGib    GiB retained beyond the free retention window (default 0)
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const ingestionGib = Number(spec.ingestionGib ?? 0);
    const vendedGib = Number(spec.vendedGib ?? 0);
    const retainedGib = Number(spec.retainedGib ?? 0);

    const lines: EstimateLine[] = [];

    const storage = this.skuByDescription('Log Storage cost');
    if (storage && ingestionGib > 0) {
      const billableGib = Math.max(0, ingestionGib - CloudLoggingPricing.FREE_INGEST_GIB);
      const unit = this.marginalRate(storage);
      lines.push({
        label: 'Log ingestion (Log Storage)',
        quantity: billableGib,
        unit: 'GiB',
        unitPriceUsd: unit,
        monthlyUsd: billableGib * unit,
      });
    }

    const vended = this.skuByDescription('Vended Logs Storage');
    if (vended && vendedGib > 0) {
      const unit = skuUnitPriceUsd(vended);
      lines.push({
        label: 'Vended logs ingestion',
        quantity: vendedGib,
        unit: 'GiB',
        unitPriceUsd: unit,
        monthlyUsd: vendedGib * unit,
      });
    }

    const retention = this.skuByDescription('Log Retention cost');
    if (retention && retainedGib > 0) {
      const unit = skuUnitPriceUsd(retention);
      lines.push({
        label: 'Log retention',
        quantity: retainedGib,
        unit: 'GiB.mo',
        unitPriceUsd: unit,
        monthlyUsd: retainedGib * unit,
      });
    }

    const monthlyUsd = lines.reduce((sum, line) => sum + line.monthlyUsd, 0);

    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd,
      lines,
      assumptions: [
        `First ${CloudLoggingPricing.FREE_INGEST_GIB} GiB of log ingestion per project per month are free.`,
        'Vended logs and retention SKUs are billed globally (region-independent).',
        'retainedGib counts only volume held beyond the included 30-day retention window.',
        'Spec keys: ingestionGib, vendedGib, retainedGib (all GiB, default 0).',
      ],
    };
  }

  private skuByDescription(description: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) => this.isRelevant(sku) && sku.description === description,
    );
  }

  // Tiered ingestion charges $0 up to the free allotment; use the first paid tier.
  private marginalRate(sku: RawSku): number {
    const paid = skuTiers(sku).find((tier) => tier.unitPriceUsd > 0);
    return paid?.unitPriceUsd ?? skuUnitPriceUsd(sku);
  }
}
