import { ServicePricingStrategy } from '../strategy.ts';
import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { HOURS_PER_MONTH, skuRegions, skuUnitPriceUsd } from '../sku.ts';

// Kubernetes Engine (GKE). Every SKU lives under Compute/Kubernetes with a non-zero
// tiered rate, so all of them are pricing-relevant and the default isRelevant() stays.
//
// estimate() models a GKE Autopilot workload, the one mode GKE prices directly:
//   cluster management fee ($/h, global) + Autopilot pod requests for vCPU, memory and
//   ephemeral storage (per-hour SKUs, region-scoped) * 730h. Standard mode is excluded
//   because its node cost is Compute Engine VM pricing, billed by a different service.
export class KubernetesEnginePricing extends ServicePricingStrategy {
  readonly serviceId = 'CCD8-9BF1-090E';
  readonly serviceName = 'Kubernetes Engine';

  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const vcpus = num(spec.vcpus, 0.5);
    const memoryGib = num(spec.memoryGib, 1);
    const ephemeralGib = num(spec.ephemeralGib, 0);
    const clusters = num(spec.clusters, 1);

    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      'Models GKE Autopilot only (Standard node cost is billed as Compute Engine VMs).',
      'spec keys: region, vcpus (default 0.5), memoryGib (default 1), ephemeralGib (default 0), clusters (default 1).',
      'Cluster management fee is a global $/h SKU; pod request prices are region-scoped per-hour SKUs.',
      `Monthly cost = per-hour rate * ${HOURS_PER_MONTH} hours.`,
    ];

    const fee = this.globalOnDemand('Autopilot Kubernetes Clusters');
    if (fee) {
      const rate = skuUnitPriceUsd(fee);
      lines.push(monthly('Autopilot cluster management fee', clusters, 'cluster', rate));
    } else {
      assumptions.push('No Autopilot cluster management SKU found; fee omitted.');
    }

    // Pod mCPU SKU is priced per milli-CPU-hour, so scale vCPUs by 1000.
    const cpu = this.regionalOnDemand('Autopilot Pod mCPU Requests', region);
    if (cpu) {
      const rate = skuUnitPriceUsd(cpu);
      lines.push(monthly('Autopilot pod vCPU requests', vcpus * 1000, 'mCPU', rate));
    } else {
      assumptions.push(`No Autopilot pod vCPU SKU in ${region}; vCPU cost omitted.`);
    }

    const mem = this.regionalOnDemand('Autopilot Pod Memory Requests', region);
    if (mem) {
      const rate = skuUnitPriceUsd(mem);
      lines.push(monthly('Autopilot pod memory requests', memoryGib, 'GiB', rate));
    } else {
      assumptions.push(`No Autopilot pod memory SKU in ${region}; memory cost omitted.`);
    }

    if (ephemeralGib > 0) {
      const eph = this.regionalOnDemand('Autopilot Pod Ephemeral Storage Requests', region);
      if (eph) {
        const rate = skuUnitPriceUsd(eph);
        lines.push(monthly('Autopilot pod ephemeral storage requests', ephemeralGib, 'GiB', rate));
      } else {
        assumptions.push(`No Autopilot ephemeral storage SKU in ${region}; storage cost omitted.`);
      }
    }

    const monthlyUsd = lines.reduce((sum, line) => sum + line.monthlyUsd, 0);
    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd,
      lines,
      assumptions,
    };
  }

  private globalOnDemand(description: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) => sku.category?.usageType === 'OnDemand' && sku.description === description,
    );
  }

  // Region SKUs carry the region in the description suffix "(region)" rather than a
  // shared base description, so match on both the prefix and the region tag.
  private regionalOnDemand(prefix: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        sku.category?.usageType === 'OnDemand' &&
        sku.description === `${prefix} (${region})` &&
        skuRegions(sku).includes(region),
    );
  }
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function monthly(label: string, quantity: number, unit: string, unitPriceUsd: number): EstimateLine {
  return {
    label,
    quantity,
    unit,
    unitPriceUsd,
    monthlyUsd: quantity * unitPriceUsd * HOURS_PER_MONTH,
  };
}
