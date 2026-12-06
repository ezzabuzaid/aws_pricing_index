import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { skuTiers, skuUnitPriceUsd, skuUsageUnit } from '../sku.ts';

// Cloud Pub/Sub bills on three axes, all global (no per-region SKUs):
//   throughput  — message delivery volume, $/TiB ("Message Delivery Basic" is the base rate,
//                 with destination/import variants billed at higher $/TiB).
//   storage     — retained message backlog, $/GiB.mo ("... message backlog", retained acks, snapshots).
//   egress      — cross-region/internet data delivery, $/GiB (the Network family SKUs).
// Some egress SKUs (intra-region, delivery to Google products) are published at $0 with no
// usable unit price; they are dropped as noise.
export class CloudPubSubPricing extends ServicePricingStrategy {
  readonly serviceId = 'A1E8-BE35-7EBC';
  readonly serviceName = 'Cloud Pub/Sub';

  private static readonly TIB_PER_GIB = 1 / 1024;

  protected isRelevant(sku: RawSku): boolean {
    return skuUnitPriceUsd(sku) > 0 || skuTiers(sku).some((t) => t.unitPriceUsd > 0);
  }

  // Monthly model for a Pub/Sub workload. Spec keys (besides region):
  //   throughputGib   GiB published+delivered this month, billed via "Message Delivery Basic" (default 0).
  //   storageGib      GiB of message backlog retained, averaged over the month (default 0).
  //   egressGib       GiB of inter-region/internet data delivery (default 0).
  //   egressDescription  substring picking the egress SKU; default 'Inter-region data delivery'.
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const throughputGib = num(spec.throughputGib, 0);
    const storageGib = num(spec.storageGib, 0);
    const egressGib = num(spec.egressGib, 0);
    const egressDescription = typeof spec.egressDescription === 'string'
      ? spec.egressDescription
      : 'Inter-region data delivery';

    const lines: EstimateLine[] = [];

    const throughputSku = this.byDescription('Message Delivery Basic');
    if (throughputSku && throughputGib > 0) {
      const rate = this.marginalRate(throughputSku); // USD per TiB
      const tib = throughputGib * CloudPubSubPricing.TIB_PER_GIB;
      lines.push(line('Message delivery throughput', tib, skuUsageUnit(throughputSku), rate));
    }

    const storageSku = this.byDescription('Subscriptions message backlog');
    if (storageSku && storageGib > 0) {
      const rate = skuUnitPriceUsd(storageSku); // USD per GiB.mo
      lines.push(line('Message backlog storage', storageGib, skuUsageUnit(storageSku), rate));
    }

    if (egressGib > 0) {
      const egressSku = this.service.skus.find(
        (s) => this.isRelevant(s) && s.description.includes(egressDescription),
      );
      if (egressSku) {
        const rate = skuUnitPriceUsd(egressSku); // USD per GiB
        lines.push(line(egressSku.description, egressGib, skuUsageUnit(egressSku), rate));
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
        'Pub/Sub SKUs are global; the region spec is informational only.',
        'Throughput billed via "Message Delivery Basic" at $40/TiB; the first 10 GiB/month are free.',
        'Storage billed at the message-backlog rate ($/GiB.mo) on the average retained backlog.',
        egressGib > 0
          ? `Egress billed via the SKU matching "${egressDescription}" ($/GiB).`
          : 'Egress not modeled (egressGib = 0).',
        'Destination-specific delivery and import connector surcharges are not modeled.',
      ],
    };
  }

  private byDescription(description: string): RawSku | undefined {
    return this.service.skus.find((sku) => sku.description === description);
  }

  // The base throughput SKU is tiered: $0 free allowance then a paid $/TiB rate.
  private marginalRate(sku: RawSku): number {
    const paid = skuTiers(sku).find((tier) => tier.unitPriceUsd > 0);
    return paid?.unitPriceUsd ?? skuUnitPriceUsd(sku);
  }
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function line(label: string, quantity: number, unit: string, unitPriceUsd: number): EstimateLine {
  return { label, quantity, unit, unitPriceUsd, monthlyUsd: quantity * unitPriceUsd };
}
