import { ServicePricingStrategy } from '../strategy.ts';
import type { RawSku, EstimateSpec, EstimateResult, EstimateLine, NormalizedPrice } from '../types.ts';
import { firstPricingExpression, skuRegions, skuTiers } from '../sku.ts';

// Storage class -> description prefix for the $/GiB.mo at-rest SKUs.
const STORAGE_CLASS_PREFIX: Record<string, RegExp> = {
  standard: /^Standard Storage/,
  nearline: /^Nearline Storage/,
  coldline: /^Coldline Storage/,
  archive: /^Archive Storage/,
};

// Cloud Storage (GCS): at-rest $/GiB.mo by class+region, operations $/10k, retrieval & egress $/GiB.
export class CloudStoragePricing extends ServicePricingStrategy {
  readonly serviceId = '95FF-2EF5-5EA1';
  readonly serviceName = 'Cloud Storage';

  // Effective per-unit price. Many GCS SKUs (regional storage, regional ops) start with a
  // $0 free-allowance tier (start=0) and only charge beyond it, so the start=0 rate is $0.
  // Use the first priced tier — the real marginal rate a user pays past the free allowance.
  private effectivePriceUsd(sku: RawSku): number {
    const paid = skuTiers(sku).find((tier) => tier.unitPriceUsd > 0);
    return paid?.unitPriceUsd ?? 0;
  }

  // Keep every priced GCS SKU (incl. Tagging — they carry real per-operation rates).
  protected isRelevant(sku: RawSku): boolean {
    const expr = firstPricingExpression(sku);
    if (!expr) return false;
    if (this.effectivePriceUsd(sku) <= 0) return false;
    return true;
  }

  // The base normalize() reads the start=0 tier, which is $0 for free-allowance SKUs.
  // Re-report unitPriceUsd as the effective (first priced) rate so every row is > 0.
  normalize(): NormalizedPrice[] {
    return super.normalize().map((row) => {
      if (row.unitPriceUsd > 0) return row;
      const sku = this.service.skus.find((candidate) => candidate.skuId === row.skuId);
      return sku ? { ...row, unitPriceUsd: this.effectivePriceUsd(sku) } : row;
    });
  }

  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const storageClass = String(spec.storageClass ?? 'standard').toLowerCase();
    const storedGiB = Number(spec.storedGiB ?? 0);
    const classAOps = Number(spec.classAOps ?? 0); // writes/lists (e.g. PUT, POST, list)
    const classBOps = Number(spec.classBOps ?? 0); // reads (e.g. GET, HEAD)

    const classRe = STORAGE_CLASS_PREFIX[storageClass];
    if (!classRe) {
      throw new Error(`Unknown storageClass "${storageClass}" (use standard|nearline|coldline|archive)`);
    }

    const lines: EstimateLine[] = [];
    const assumptions: string[] = [
      'spec keys: region, storageClass (standard|nearline|coldline|archive), storedGiB, classAOps, classBOps',
      'storedGiB is average data at rest for the month, priced at $/GiB.mo for the chosen class+region',
      'classAOps = writes/list ops, classBOps = read ops; priced per operation from the matching Class A/B SKU',
      'operation SKUs are region-agnostic (global) in the catalog; the matching storage-class tier is used',
      'retrieval fees, early-delete charges, and network egress are not modeled here',
    ];

    const storageSku = this.pickStorage(region, classRe);
    if (storageSku) {
      const unit = this.effectivePriceUsd(storageSku);
      lines.push({
        label: `${this.titleCase(storageClass)} storage at rest`,
        quantity: storedGiB,
        unit: 'GiB.mo',
        unitPriceUsd: unit,
        monthlyUsd: storedGiB * unit,
      });
    } else {
      assumptions.push(`No ${storageClass} storage SKU found for region "${region}"`);
    }

    const classASku = this.pickOps(storageClass, 'A');
    if (classASku && classAOps > 0) {
      const unit = this.effectivePriceUsd(classASku);
      lines.push({
        label: 'Class A operations',
        quantity: classAOps,
        unit: 'operation',
        unitPriceUsd: unit,
        monthlyUsd: classAOps * unit,
      });
    }

    const classBSku = this.pickOps(storageClass, 'B');
    if (classBSku && classBOps > 0) {
      const unit = this.effectivePriceUsd(classBSku);
      lines.push({
        label: 'Class B operations',
        quantity: classBOps,
        unit: 'operation',
        unitPriceUsd: unit,
        monthlyUsd: classBOps * unit,
      });
    }

    const monthlyUsd = lines.reduce((sum, line) => sum + line.monthlyUsd, 0);
    return { serviceId: this.serviceId, serviceName: this.serviceName, region, monthlyUsd, lines, assumptions };
  }

  // Best at-rest SKU for a region: prefer a priced single-region SKU, fall back to dual/multi-region.
  private pickStorage(region: string, classRe: RegExp): RawSku | undefined {
    const candidates = this.service.skus.filter(
      (sku) =>
        skuRegions(sku).includes(region) &&
        classRe.test(sku.description) &&
        firstPricingExpression(sku)?.usageUnit === 'GiBy.mo' &&
        !/Early Delete|Autoclass|Tagging|HNS/.test(sku.description),
    );
    candidates.sort((a, b) => {
      const priced = (sku: RawSku) => (this.effectivePriceUsd(sku) > 0 ? 0 : 1);
      const bundled = (sku: RawSku) => (/Dual-region|Multi-region/.test(sku.description) ? 1 : 0);
      return priced(a) - priced(b) || bundled(a) - bundled(b) || this.effectivePriceUsd(a) - this.effectivePriceUsd(b);
    });
    return candidates[0];
  }

  // Cheapest priced Class A/B operation SKU for the chosen storage class.
  private pickOps(storageClass: string, opClass: string): RawSku | undefined {
    const classWord = this.titleCase(storageClass === 'standard' ? 'standard' : storageClass);
    const re = new RegExp(`${classWord} Class ${opClass} Operations$`);
    return this.service.skus
      .filter(
        (sku) =>
          re.test(sku.description) &&
          !/Tagging|Autoclass|HNS/.test(sku.description) &&
          this.effectivePriceUsd(sku) > 0,
      )
      .sort((a, b) => this.effectivePriceUsd(a) - this.effectivePriceUsd(b))[0];
  }

  private titleCase(value: string): string {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }
}
