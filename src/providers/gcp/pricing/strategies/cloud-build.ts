import { ServicePricingStrategy } from '../strategy.ts';
import type { EstimateSpec, EstimateResult, EstimateLine, RawSku } from '../types.ts';
import { firstPricingExpression, tierUsd } from '../sku.ts';

// Cloud Build (8B5D-EF7D-EB12).
// All catalog SKUs are pricing-relevant: default/private-pool worker vCPU+RAM+SSD
// per-minute rates, the default-pool "Build time" SKU, and network egress. The clean
// monthly model keys off the default-pool build-time SKU, which is metered in build-minutes
// with a monthly free allotment (the first tier is $0 up to startUsageAmount).
export class CloudBuildPricing extends ServicePricingStrategy {
  readonly serviceId = '8B5D-EF7D-EB12';
  readonly serviceName = 'Cloud Build';

  private buildTimeSku(): RawSku | undefined {
    return this.service.skus.find(
      (sku) => sku.category?.resourceGroup === 'Build' && sku.description.startsWith('Build time'),
    );
  }

  // spec: { region, buildMinutes }
  //   buildMinutes - default-pool build-minutes consumed per month.
  // Cloud Build's headline cost is default-pool build time; private-pool worker SKUs price
  // the underlying Compute machine and are estimated by that service, not here.
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const buildMinutes = Number(spec.buildMinutes ?? 0);

    const sku = this.buildTimeSku();
    if (!sku) throw new Error(`${this.serviceName}: no Build time SKU in catalog`);
    const expr = firstPricingExpression(sku);
    const rates = expr?.tieredRates ?? [];

    const freeTier = rates.find((r) => tierUsd(r) === 0);
    const freeMinutes = freeTier ? (rates[rates.indexOf(freeTier) + 1]?.startUsageAmount ?? 0) : 0;
    const paidRate = rates.find((r) => tierUsd(r) > 0);
    const ratePerMinute = paidRate ? tierUsd(paidRate) : 0;

    const billableMinutes = Math.max(0, buildMinutes - freeMinutes);
    const lines: EstimateLine[] = [
      {
        label: `${sku.description} (default pool, billable build-minutes)`,
        quantity: billableMinutes,
        unit: expr?.usageUnit ?? 'min',
        unitPriceUsd: ratePerMinute,
        monthlyUsd: billableMinutes * ratePerMinute,
      },
    ];

    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd: lines.reduce((sum, line) => sum + line.monthlyUsd, 0),
      lines,
      assumptions: [
        'spec.buildMinutes = default-pool build-minutes consumed per month.',
        `First ${freeMinutes} build-minutes/month are free; overage billed at $${ratePerMinute}/min (SKU ${sku.skuId}).`,
        'Default-pool build time is region-agnostic (global SKU); region affects only private-pool worker and egress SKUs, which are out of scope for this estimate.',
        'Excludes private-pool worker vCPU/RAM/SSD and network egress charges.',
      ],
    };
  }
}
