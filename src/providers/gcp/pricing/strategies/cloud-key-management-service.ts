import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { skuRegions, skuUnitPriceUsd, skuUsageUnit } from '../sku.ts';

// Cloud KMS billing has two dimensions, both already present as OnDemand SKUs:
//  - active key versions, charged per version per month (usageUnit "mo")
//  - cryptographic operations, charged per call (usageUnit "count")
// Every SKU in this service is a real KMS price line, so isRelevant keeps them all.
export class CloudKmsPricing extends ServicePricingStrategy {
  readonly serviceId = 'EE2F-D110-890C';
  readonly serviceName = 'Cloud Key Management Service (KMS)';

  // Description fragments for the three protection levels of an active *symmetric* key version.
  private static readonly KEY_VERSION_SKU: Record<string, string> = {
    software: 'Active software symmetric key versions',
    hsm: 'Active HSM symmetric key versions',
    external: 'Active external symmetric key versions',
  };

  // Per-call SKUs for symmetric crypto operations by protection level.
  private static readonly OPERATION_SKU: Record<string, string> = {
    software: 'Cryptographic operations with a software symmetric key',
    hsm: 'HSM symmetric cryptographic operations',
    external: 'External symmetric cryptographic operations',
  };

  protected isRelevant(sku: RawSku): boolean {
    return sku.category?.resourceGroup === 'KMS';
  }

  // Spec keys:
  //   region            (required) GCP region/multiregion id, e.g. "us-central1"
  //   protectionLevel   "software" | "hsm" | "external" (default "software")
  //   activeKeyVersions number of active symmetric key versions billed monthly (default 0)
  //   monthlyOperations number of cryptographic operations per month (default 0)
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const protectionLevel = (spec.protectionLevel as string) ?? 'software';
    const activeKeyVersions = Number(spec.activeKeyVersions ?? 0);
    const monthlyOperations = Number(spec.monthlyOperations ?? 0);

    const versionFragment = CloudKmsPricing.KEY_VERSION_SKU[protectionLevel];
    const operationFragment = CloudKmsPricing.OPERATION_SKU[protectionLevel];
    if (!versionFragment || !operationFragment) {
      throw new Error(`Unknown protectionLevel "${protectionLevel}" (use software|hsm|external)`);
    }

    const versionSku = this.requireSku(versionFragment, region);
    const operationSku = this.requireSku(operationFragment, region);

    const versionPrice = skuUnitPriceUsd(versionSku);
    const operationPrice = skuUnitPriceUsd(operationSku);

    const lines: EstimateLine[] = [];
    if (activeKeyVersions > 0) {
      lines.push({
        label: `Active ${protectionLevel} symmetric key versions`,
        quantity: activeKeyVersions,
        unit: skuUsageUnit(versionSku),
        unitPriceUsd: versionPrice,
        monthlyUsd: activeKeyVersions * versionPrice,
      });
    }
    if (monthlyOperations > 0) {
      lines.push({
        label: `${protectionLevel} symmetric cryptographic operations`,
        quantity: monthlyOperations,
        unit: skuUsageUnit(operationSku),
        unitPriceUsd: operationPrice,
        monthlyUsd: monthlyOperations * operationPrice,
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
        `protectionLevel=${protectionLevel}`,
        'Models symmetric keys only; asymmetric/MAC keys and HSM instance fees are separate SKUs.',
        'Active key versions billed per version per month; operations billed per call.',
        'No free tier applied.',
      ],
    };
  }

  private requireSku(descriptionIncludes: string, region: string): RawSku {
    const sku = this.service.skus.find(
      (candidate) =>
        candidate.description === descriptionIncludes && skuRegions(candidate).includes(region),
    );
    if (!sku) {
      throw new Error(`No KMS SKU "${descriptionIncludes}" priced in region "${region}"`);
    }
    return sku;
  }
}
