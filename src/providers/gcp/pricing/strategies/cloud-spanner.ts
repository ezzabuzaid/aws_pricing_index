import { ServicePricingStrategy } from '../strategy.ts';
import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { skuRegions, skuUnitPriceUsd, HOURS_PER_MONTH } from '../sku.ts';

// Cloud Spanner pricing. SKUs split into compute (per node-hour),
// storage/backup (per GiB.mo), replication & network egress (per GiB).
export class CloudSpannerPricing extends ServicePricingStrategy {
  readonly serviceId = 'CC63-0873-48FD';
  readonly serviceName = 'Cloud Spanner';

  // Every SKU is a real, priced ApplicationServices/OnDemand line; keep all.
  protected isRelevant(_sku: RawSku): boolean {
    return true;
  }

  // Monthly model: node-hours + database storage (+ optional backup storage).
  // Spec keys:
  //   region          GCP region the instance config lives in (regional configs only)
  //   nodes            number of Spanner nodes (default 1; 1 node = 1000 processing units)
  //   storageGiB       provisioned database storage in GiB (default 0)
  //   backupGiB        backup storage in GiB (default 0)
  //   hoursPerMonth    running hours (default 730)
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const nodes = Number(spec.nodes ?? 1);
    const storageGiB = Number(spec.storageGiB ?? 0);
    const backupGiB = Number(spec.backupGiB ?? 0);
    const hours = Number(spec.hoursPerMonth ?? HOURS_PER_MONTH);

    const nodeSku = this.findInRegion(
      (s) => s.description.startsWith('Server Node for') && s.description.includes('Regional Configuration'),
      region,
    );
    if (!nodeSku) {
      throw new Error(`No regional Server Node SKU for region ${region}`);
    }
    const storageSku = this.findInRegion(
      (s) =>
        s.description.startsWith('Storage for') &&
        s.description.includes('Regional Configuration'),
      region,
    );
    const backupSku = this.findInRegion(
      (s) => s.description.startsWith('Backup storage for Regional Configuration'),
      region,
    );

    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      'Regional instance configuration; multi-region configs are not modeled.',
      `${nodes} node(s) running ${hours} h/month (1 node = 1000 processing units).`,
    ];

    const nodeHourPrice = skuUnitPriceUsd(nodeSku);
    const nodeQty = nodes * hours;
    lines.push({
      label: nodeSku.description,
      quantity: nodeQty,
      unit: 'h',
      unitPriceUsd: nodeHourPrice,
      monthlyUsd: nodeQty * nodeHourPrice,
    });

    if (storageGiB > 0 && storageSku) {
      const p = skuUnitPriceUsd(storageSku);
      lines.push({
        label: storageSku.description,
        quantity: storageGiB,
        unit: 'GiBy.mo',
        unitPriceUsd: p,
        monthlyUsd: storageGiB * p,
      });
    } else if (storageGiB > 0) {
      assumptions.push(`No regional storage SKU found for ${region}; storage cost omitted.`);
    }

    if (backupGiB > 0 && backupSku) {
      const p = skuUnitPriceUsd(backupSku);
      lines.push({
        label: backupSku.description,
        quantity: backupGiB,
        unit: 'GiBy.mo',
        unitPriceUsd: p,
        monthlyUsd: backupGiB * p,
      });
    } else if (backupGiB > 0) {
      assumptions.push(`No regional backup SKU found for ${region}; backup cost omitted.`);
    }

    const monthlyUsd = lines.reduce((sum, l) => sum + l.monthlyUsd, 0);
    return { serviceId: this.serviceId, serviceName: this.serviceName, region, monthlyUsd, lines, assumptions };
  }

  private findInRegion(match: (sku: RawSku) => boolean, region: string): RawSku | undefined {
    return this.service.skus.find((sku) => match(sku) && skuRegions(sku).includes(region));
  }
}
