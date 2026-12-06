import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { skuRegions, skuTiers, skuUnitPriceUsd, skuUsageUnit } from '../sku.ts';

// Cloud Run pricing: CPU/Memory billed per vCPU-second and GiB-second, plus per-request fees.
// Two billing modes exist (instance-based, the default, and request-based); GPU, disk and
// network egress SKUs are also published. Commitment/CUD SKUs are dropped: they carry a
// placeholder "1 per hour" rate and represent contractual discounts, not usable unit prices.
export class CloudRunPricing extends ServicePricingStrategy {
  readonly serviceId = '152E-C115-5142';
  readonly serviceName = 'Cloud Run';

  protected isRelevant(sku: RawSku): boolean {
    const desc = sku.description;
    if (/Commitment|Committed Use/i.test(desc)) return false;
    return skuUnitPriceUsd(sku) > 0 || skuTiers(sku).length > 0;
  }

  // Monthly cost for a service using instance-based billing (the Cloud Run default).
  // Spec keys:
  //   region        target region (required), e.g. 'us-central1'
  //   vcpu          allocated vCPUs per instance (default 1)
  //   memoryGib     allocated memory GiB per instance (default 0.5)
  //   instanceHours billable instance-hours per month (default 730 = one always-on instance)
  //   requestsMillions  requests served per month, in millions (default 0)
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const vcpu = num(spec.vcpu, 1);
    const memoryGib = num(spec.memoryGib, 0.5);
    const instanceHours = num(spec.instanceHours, 730);
    const requestsMillions = num(spec.requestsMillions, 0);

    const cpuSku = this.findInstance('Services CPU (Instance-based billing)', region);
    const memSku = this.findInstance('Services Memory (Instance-based billing)', region);
    if (!cpuSku || !memSku) {
      throw new Error(`Cloud Run instance-based CPU/Memory SKUs not found for region ${region}`);
    }

    const cpuRate = skuUnitPriceUsd(cpuSku); // USD per vCPU-second
    const memRate = skuUnitPriceUsd(memSku); // USD per GiB-second
    const seconds = instanceHours * 3600;

    const lines: EstimateLine[] = [
      line('vCPU time', vcpu * seconds, skuUsageUnit(cpuSku), cpuRate),
      line('Memory time', memoryGib * seconds, skuUsageUnit(memSku), memRate),
    ];

    const reqSku = this.service.skus.find((s) => s.description === 'Requests');
    if (reqSku && requestsMillions > 0) {
      const requests = requestsMillions * 1_000_000;
      const reqLine = tieredRequestLine(reqSku, requests);
      lines.push(reqLine);
    }

    const monthlyUsd = lines.reduce((sum, l) => sum + l.monthlyUsd, 0);

    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd,
      lines,
      assumptions: [
        'Instance-based billing (Cloud Run default); CPU is always allocated.',
        `${vcpu} vCPU, ${memoryGib} GiB memory per instance.`,
        `${instanceHours} billable instance-hours/month (730 = one always-on instance).`,
        requestsMillions > 0
          ? `${requestsMillions}M requests/month; first 2M free, remainder at the marginal SKU rate.`
          : 'Requests not modeled (requestsMillions = 0).',
        'GPU, ephemeral disk, network egress and committed-use discounts excluded.',
      ],
    };
  }

  private findInstance(descriptionPrefix: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        sku.description.startsWith(descriptionPrefix) && skuRegions(sku).includes(region),
    );
  }
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function line(label: string, quantity: number, unit: string, unitPriceUsd: number): EstimateLine {
  return { label, quantity, unit, unitPriceUsd, monthlyUsd: quantity * unitPriceUsd };
}

// Requests SKU is tiered (free allowance then a marginal $/request rate); cost the volume tier by tier.
function tieredRequestLine(reqSku: RawSku, requests: number): EstimateLine {
  const tiers = skuTiers(reqSku).sort((a, b) => a.startUsageAmount - b.startUsageAmount);
  let monthly = 0;
  for (let i = 0; i < tiers.length; i++) {
    const start = tiers[i]!.startUsageAmount;
    const end = i + 1 < tiers.length ? tiers[i + 1]!.startUsageAmount : Infinity;
    if (requests <= start) break;
    const inTier = Math.min(requests, end) - start;
    monthly += inTier * tiers[i]!.unitPriceUsd;
  }
  const marginal = tiers[tiers.length - 1]?.unitPriceUsd ?? 0;
  return {
    label: 'Requests',
    quantity: requests,
    unit: skuUsageUnit(reqSku),
    unitPriceUsd: marginal,
    monthlyUsd: monthly,
  };
}
