import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { firstPricingExpression, skuRegions, skuUnitPriceUsd, HOURS_PER_MONTH } from '../sku.ts';

// Compute Engine. SKUs split across resourceFamily Compute|Network|License|Storage.
// The monthly model bills predefined-VM vCPU + RAM hourly, optional GPU hourly, plus boot-disk GiB/mo.
export class ComputeEnginePricing extends ServicePricingStrategy {
  readonly serviceId = '6F81-5844-456A';
  readonly serviceName = 'Compute Engine';

  // Keep only SKUs that carry a real price; drop catalogue entries with no tiered rate.
  protected isRelevant(sku: RawSku): boolean {
    const expr = firstPricingExpression(sku);
    return Boolean(expr && (expr.tieredRates?.length ?? 0) > 0);
  }

  // spec keys: region; vcpus, ramGib; family ('E2'|'N1'|'N2'|'N2D'|'C3'...), default 'E2';
  // gpuType (e.g. 'Nvidia Tesla T4'), gpuCount; bootDiskGib, diskType ('Balanced'|'SSD backed'|'Storage'); hoursPerMonth.
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const family = (spec.family as string) ?? 'E2';
    const vcpus = (spec.vcpus as number) ?? 0;
    const ramGib = (spec.ramGib as number) ?? 0;
    const gpuType = spec.gpuType as string | undefined;
    const gpuCount = (spec.gpuCount as number) ?? 0;
    const bootDiskGib = (spec.bootDiskGib as number) ?? 0;
    const diskType = (spec.diskType as string) ?? 'Balanced';
    const hours = (spec.hoursPerMonth as number) ?? HOURS_PER_MONTH;

    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      `Region ${region}; predefined ${family} machine type billed by vCPU + RAM.`,
      `On-demand list price; no sustained-use or committed-use discounts applied.`,
      `${hours} hours/month (HOURS_PER_MONTH default).`,
    ];

    const coreSku = this.findPriced(`${family} Instance Core`, region) ?? this.findPriced(`${family} Predefined Instance Core`, region);
    const ramSku = this.findPriced(`${family} Instance Ram`, region) ?? this.findPriced(`${family} Predefined Instance Ram`, region);
    if (!coreSku || !ramSku) {
      throw new Error(`No predefined ${family} core/RAM SKUs in ${region}`);
    }

    if (vcpus > 0) {
      const unit = skuUnitPriceUsd(coreSku);
      lines.push(this.line(`${family} vCPU`, vcpus * hours, 'vCPU-hour', unit));
    }
    if (ramGib > 0) {
      const unit = skuUnitPriceUsd(ramSku);
      lines.push(this.line(`${family} RAM`, ramGib * hours, 'GiB-hour', unit));
    }

    if (gpuType && gpuCount > 0) {
      const gpuSku = this.findPriced(`${gpuType} GPU running in`, region);
      if (!gpuSku) {
        assumptions.push(`GPU '${gpuType}' not offered in ${region}; omitted.`);
      } else {
        lines.push(this.line(`${gpuType} GPU`, gpuCount * hours, 'GPU-hour', skuUnitPriceUsd(gpuSku)));
      }
    }

    if (bootDiskGib > 0) {
      const diskSku = this.findPricedExact(`${diskType} PD Capacity`, region);
      if (!diskSku) {
        assumptions.push(`Disk type '${diskType} PD Capacity' not found in ${region}; boot disk omitted.`);
      } else {
        lines.push({
          label: `${diskType} persistent disk`,
          quantity: bootDiskGib,
          unit: 'GiB-month',
          unitPriceUsd: skuUnitPriceUsd(diskSku),
          monthlyUsd: bootDiskGib * skuUnitPriceUsd(diskSku),
        });
      }
    }

    const monthlyUsd = lines.reduce((sum, l) => sum + l.monthlyUsd, 0);
    return { serviceId: this.serviceId, serviceName: this.serviceName, region, monthlyUsd, lines, assumptions };
  }

  private line(label: string, quantity: number, unit: string, unitPriceUsd: number): EstimateLine {
    return { label, quantity, unit, unitPriceUsd, monthlyUsd: quantity * unitPriceUsd };
  }

  // Predefined core/RAM SKUs are published per multi-region (".. running in Americas"); match by
  // description prefix within the requested region rather than the exact zone label.
  private findPriced(descriptionIncludes: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        sku.category?.usageType === 'OnDemand' &&
        sku.description.includes(descriptionIncludes) &&
        skuRegions(sku).includes(region) &&
        this.isRelevant(sku),
    );
  }

  // Disk capacity SKUs carry exact names; an exact match avoids picking the costlier "Regional ..." variant.
  private findPricedExact(description: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        sku.category?.usageType === 'OnDemand' &&
        sku.description === description &&
        skuRegions(sku).includes(region) &&
        this.isRelevant(sku),
    );
  }
}
