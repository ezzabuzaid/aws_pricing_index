import { ServicePricingStrategy } from '../strategy.ts';
import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { firstPricingExpression, skuTiers, skuUsageUnit } from '../sku.ts';

// Cloud Monitoring is usage-metered: a handful of global, OnDemand SKUs (metric
// ingestion volume, Prometheus/workload samples, uptime checks, synthetic executions,
// API requests). Every SKU carries a real tiered $/unit schedule, so the monthly model
// is the sum of each metered dimension priced through its own tiers.
export class CloudMonitoringPricing extends ServicePricingStrategy {
  readonly serviceId = '58CD-E7C3-72CA';
  readonly serviceName = 'Cloud Monitoring';

  // All SKUs are billable OnDemand monitoring SKUs; keep any with a pricing expression.
  protected isRelevant(sku: RawSku): boolean {
    return firstPricingExpression(sku) !== undefined;
  }

  // Spec keys (all optional except region):
  //   region: string (Cloud Monitoring pricing is global; region echoed for reporting)
  //   metricVolumeMiB: chargeable metric ingestion volume per month (MiB) -> "Metric Volume"
  //   prometheusSamples: Managed Service for Prometheus samples ingested -> "Prometheus Samples Ingested"
  //   workloadSamples: workload metric samples ingested -> "Workload Metrics Samples Ingested"
  //   uptimeChecks: uptime-check executions -> "Monitoring Uptime Checks"
  //   syntheticExecutions: synthetic monitor executions -> "Synthetic Monitor Executions"
  //   apiRequests: monitoring API read/write requests -> "Monitoring API Requests"
  estimate(spec: EstimateSpec): EstimateResult {
    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      'Cloud Monitoring billing is global; the region field is for reporting only.',
      'Each dimension is priced through its actual tiered schedule (free allotments applied first).',
    ];

    const dimensions: { key: string; description: string; label: string }[] = [
      { key: 'metricVolumeMiB', description: 'Metric Volume', label: 'Metric ingestion volume' },
      { key: 'prometheusSamples', description: 'Prometheus Samples Ingested', label: 'Prometheus samples ingested' },
      { key: 'workloadSamples', description: 'Workload Metrics Samples Ingested', label: 'Workload metric samples ingested' },
      { key: 'uptimeChecks', description: 'Monitoring Uptime Checks', label: 'Uptime check executions' },
      { key: 'syntheticExecutions', description: 'Synthetic Monitor Executions', label: 'Synthetic monitor executions' },
      { key: 'apiRequests', description: 'Monitoring API Requests', label: 'Monitoring API requests' },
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
      assumptions.push('No usage dimensions supplied; provide e.g. metricVolumeMiB to get a non-zero estimate.');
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
