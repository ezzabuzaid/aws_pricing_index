import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { firstPricingExpression, skuRegions, skuUnitPriceUsd, HOURS_PER_MONTH } from '../sku.ts';

// Memorystore for Valkey: capacity is billed per node-hour; durability (backups + AOF) per GiB-hour.
// Node descriptions are "<Type> Node <RegionName>"; the region *code* lives in serviceRegions.
const NODE_TYPES = [
  'Custom Micro',
  'Custom Mini',
  'Custom Pico',
  'Highcpu Medium',
  'Highmem 2xlarge',
  'Highmem Medium',
  'Highmem XLarge',
  'Shared Core Nano',
  'Standard Large',
  'Standard Small',
];

export class CloudMemorystorePricing extends ServicePricingStrategy {
  readonly serviceId = 'A2B5-E0F1-B0F3';
  readonly serviceName = 'Cloud Memorystore';

  // Keep priced SKUs: per-node-hour capacity, backup/AOF storage, and inter-region egress.
  protected isRelevant(sku: RawSku): boolean {
    const expr = firstPricingExpression(sku);
    if (!expr || (expr.tieredRates ?? []).length === 0) return false;
    const group = sku.category?.resourceGroup;
    return group === 'Valkey' || group === 'InterregionEgress';
  }

  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const nodeType = (spec.nodeType as string) ?? 'Standard Small';
    const nodes = (spec.nodes as number) ?? 1;
    const backupGib = (spec.backupGib as number) ?? 0;
    const aofGib = (spec.aofGib as number) ?? 0;

    if (!NODE_TYPES.includes(nodeType)) {
      throw new Error(`Unknown nodeType "${nodeType}". Expected one of: ${NODE_TYPES.join(', ')}`);
    }

    const nodeSku = this.findNode(nodeType, region);
    if (!nodeSku) {
      throw new Error(`No "${nodeType} Node" pricing in region ${region}`);
    }

    const lines: EstimateLine[] = [];
    const nodeHourly = skuUnitPriceUsd(nodeSku);
    lines.push(this.line(`${nodeType} node`, nodes, 'node-hour', nodeHourly, nodes * nodeHourly * HOURS_PER_MONTH));

    if (backupGib > 0) {
      const sku = this.findInRegion('Backups in', region);
      if (sku) {
        const rate = skuUnitPriceUsd(sku);
        lines.push(this.line('Backup storage', backupGib, 'GiB-hour', rate, backupGib * rate * HOURS_PER_MONTH));
      }
    }

    if (aofGib > 0) {
      const sku = this.findInRegion('AOF Storage', region);
      if (sku) {
        const rate = skuUnitPriceUsd(sku);
        lines.push(this.line('AOF persistence storage', aofGib, 'GiB-hour', rate, aofGib * rate * HOURS_PER_MONTH));
      }
    }

    const monthlyUsd = lines.reduce((sum, l) => sum + l.monthlyUsd, 0);
    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd,
      lines,
      assumptions: [
        `${HOURS_PER_MONTH} hours/month, on-demand pricing in ${region}.`,
        `nodeType: capacity tier (one of ${NODE_TYPES.join(', ')}). Default "Standard Small".`,
        'nodes: number of nodes billed per node-hour. Default 1.',
        'backupGib: provisioned backup storage, billed per GiB-hour. Default 0 (omitted).',
        'aofGib: AOF persistence storage, billed per GiB-hour. Default 0 (omitted).',
        'Inter-region network egress is excluded (depends on traffic pattern).',
      ],
    };
  }

  private findNode(nodeType: string, region: string): RawSku | undefined {
    const prefix = `${nodeType} Node `;
    return this.service.skus.find(
      (sku) =>
        sku.category?.resourceGroup === 'Valkey' &&
        sku.description.startsWith(prefix) &&
        skuRegions(sku).includes(region),
    );
  }

  private findInRegion(descriptionIncludes: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        sku.category?.resourceGroup === 'Valkey' &&
        sku.description.includes(descriptionIncludes) &&
        skuRegions(sku).includes(region),
    );
  }

  private line(label: string, quantity: number, unit: string, unitPriceUsd: number, monthlyUsd: number): EstimateLine {
    return { label, quantity, unit, unitPriceUsd, monthlyUsd };
  }
}
