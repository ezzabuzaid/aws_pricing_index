import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { firstPricingExpression, skuUnitPriceUsd, HOURS_PER_MONTH } from '../sku.ts';

// GCP Networking (E505-1604-58F8): Cloud Load Balancing, Cloud NAT, VPN, Cloud CDN,
// data transfer, DNS, NGFW, Private Service Connect, etc.
//
// estimate() models the dominant, well-structured product: an external Application
// Load Balancer, whose monthly cost is a forwarding-rule hourly minimum plus
// inbound+outbound data processing per GiB. Other groups are heterogeneous one-offs
// with no shared monthly shape, so they are exposed only through normalize().
export class NetworkingPricing extends ServicePricingStrategy {
  readonly serviceId = 'E505-1604-58F8';
  readonly serviceName = 'Networking';

  // Keep every SKU that carries a usable pricing expression. Free tiers (e.g. intra-region
  // data transfer, included Cloud Armor resources) price at $0 but are still meaningful rows.
  protected isRelevant(sku: RawSku): boolean {
    const expr = firstPricingExpression(sku);
    return !!expr && (expr.tieredRates?.length ?? 0) > 0;
  }

  // spec keys:
  //   region                external ALB region, e.g. 'us-central1' (required)
  //   forwardingRules        billed forwarding rules, default 1
  //   ingressGib             monthly inbound data processed (GiB), default 0
  //   egressGib              monthly outbound data processed (GiB), default 0
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const forwardingRules = Number(spec.forwardingRules ?? 1);
    const ingressGib = Number(spec.ingressGib ?? 0);
    const egressGib = Number(spec.egressGib ?? 0);

    const ruleSku = this.findStartsWith(
      'Regional External Application Load Balancer Forwarding Rule Minimum',
      region,
    );
    const inboundSku = this.findStartsWith(
      'Regional External Application Load Balancer Inbound Data Processing',
      region,
    );
    const outboundSku = this.findStartsWith(
      'Regional External Application Load Balancer Outbound Data Processing',
      region,
    );

    if (!ruleSku || !inboundSku || !outboundSku) {
      throw new Error(`no external Application Load Balancer SKUs for region "${region}"`);
    }

    const ruleHourly = skuUnitPriceUsd(ruleSku);
    const inboundPerGib = skuUnitPriceUsd(inboundSku);
    const outboundPerGib = skuUnitPriceUsd(outboundSku);

    const lines: EstimateLine[] = [
      {
        label: 'Forwarding rule minimum',
        quantity: forwardingRules * HOURS_PER_MONTH,
        unit: 'h',
        unitPriceUsd: ruleHourly,
        monthlyUsd: forwardingRules * HOURS_PER_MONTH * ruleHourly,
      },
      {
        label: 'Inbound data processing',
        quantity: ingressGib,
        unit: 'GiB',
        unitPriceUsd: inboundPerGib,
        monthlyUsd: ingressGib * inboundPerGib,
      },
      {
        label: 'Outbound data processing',
        quantity: egressGib,
        unit: 'GiB',
        unitPriceUsd: outboundPerGib,
        monthlyUsd: egressGib * outboundPerGib,
      },
    ];

    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd: lines.reduce((sum, line) => sum + line.monthlyUsd, 0),
      lines,
      assumptions: [
        'Models a regional external Application Load Balancer only.',
        `Forwarding rule billed at the hourly minimum for ${HOURS_PER_MONTH} h/month per rule.`,
        'Data processing applies to both inbound and outbound traffic through the LB.',
        'Excludes backend egress, Cloud Armor, CDN, and cross-region transfer charges.',
        'Defaults: forwardingRules=1, ingressGib=0, egressGib=0.',
      ],
    };
  }

  private findStartsWith(prefix: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        sku.description.startsWith(prefix) && (sku.serviceRegions ?? []).includes(region),
    );
  }
}
