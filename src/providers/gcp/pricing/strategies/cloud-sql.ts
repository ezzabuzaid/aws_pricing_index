import { ServicePricingStrategy } from '../strategy.ts';
import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { HOURS_PER_MONTH, skuRegions, skuUnitPriceUsd, firstPricingExpression } from '../sku.ts';

type Engine = 'MySQL' | 'PostgreSQL' | 'SQL Server';
type Availability = 'Zonal' | 'Regional';

interface CloudSqlSpec extends EstimateSpec {
  engine?: Engine;
  availability?: Availability;
  vcpu?: number;
  ramGib?: number;
  storageGib?: number;
}

// Cloud SQL (9662-B51E-5089): managed MySQL/PostgreSQL/SQL Server.
// Billed as vCPU/h + RAM GiB/h + storage GiB/mo, plus network egress (kept in normalize, not estimated).
export class CloudSqlPricing extends ServicePricingStrategy {
  readonly serviceId = '9662-B51E-5089';
  readonly serviceName = 'Cloud SQL';

  // Drop zero-priced noise: expired promos, free-tier and free intra-region transfer SKUs.
  protected isRelevant(sku: RawSku): boolean {
    return skuUnitPriceUsd(sku) > 0;
  }

  // Base Enterprise edition only: exclude Enterprise Plus, Extended support, trial and replica variants.
  private findInstanceSku(
    group: string,
    unitMarker: string,
    engine: Engine,
    availability: Availability,
    region: string,
  ): RawSku | undefined {
    return this.service.skus.find((sku) => {
      if (sku.category?.resourceGroup !== group) return false;
      if (!skuRegions(sku).includes(region)) return false;
      const d = sku.description;
      if (/FDC Trial|Read Replica|Enterprise Plus|Extended support/.test(d)) return false;
      return (
        d.includes(engine) &&
        d.includes(availability) &&
        d.includes(unitMarker) &&
        skuUnitPriceUsd(sku) > 0
      );
    });
  }

  private findStandardStorageSku(
    engine: Engine,
    availability: Availability,
    region: string,
  ): RawSku | undefined {
    return this.service.skus.find((sku) => {
      if (sku.category?.resourceGroup !== 'SSD') return false;
      if (!skuRegions(sku).includes(region)) return false;
      const d = sku.description;
      if (/FDC Trial|Read Replica|Enterprise Plus/.test(d)) return false;
      if (firstPricingExpression(sku)?.usageUnit !== 'GiBy.mo') return false;
      return d.includes(engine) && d.includes(availability) && /- Standard storage in/.test(d);
    });
  }

  // spec keys: region, engine (default PostgreSQL), availability (default Regional/HA),
  // vcpu, ramGib, storageGib. Monthly = vCPU*h*730 + RAM*GiB.h*730 + storage*GiB.mo.
  estimate(spec: CloudSqlSpec): EstimateResult {
    const region = spec.region;
    const engine: Engine = spec.engine ?? 'PostgreSQL';
    const availability: Availability = spec.availability ?? 'Regional';
    const vcpu = spec.vcpu ?? 2;
    const ramGib = spec.ramGib ?? 8;
    const storageGib = spec.storageGib ?? 100;

    const cpuSku = this.findInstanceSku('SQLGen2InstancesCPU', '- vCPU in', engine, availability, region);
    const ramSku = this.findInstanceSku('SQLGen2InstancesRAM', '- RAM in', engine, availability, region);
    const storageSku = this.findStandardStorageSku(engine, availability, region);

    if (!cpuSku || !ramSku || !storageSku) {
      throw new Error(
        `Cloud SQL: no base ${engine}/${availability} SKUs in region "${region}" (cpu=${!!cpuSku} ram=${!!ramSku} storage=${!!storageSku})`,
      );
    }

    const cpuRate = skuUnitPriceUsd(cpuSku);
    const ramRate = skuUnitPriceUsd(ramSku);
    const storageRate = skuUnitPriceUsd(storageSku);

    const lines: EstimateLine[] = [
      {
        label: `${engine} ${availability} vCPU`,
        quantity: vcpu * HOURS_PER_MONTH,
        unit: 'vCPU-hour',
        unitPriceUsd: cpuRate,
        monthlyUsd: vcpu * HOURS_PER_MONTH * cpuRate,
      },
      {
        label: `${engine} ${availability} RAM`,
        quantity: ramGib * HOURS_PER_MONTH,
        unit: 'GiB-hour',
        unitPriceUsd: ramRate,
        monthlyUsd: ramGib * HOURS_PER_MONTH * ramRate,
      },
      {
        label: `${engine} ${availability} SSD storage`,
        quantity: storageGib,
        unit: 'GiB-month',
        unitPriceUsd: storageRate,
        monthlyUsd: storageGib * storageRate,
      },
    ];

    return {
      serviceId: this.serviceId,
      serviceName: this.serviceName,
      region,
      monthlyUsd: lines.reduce((sum, line) => sum + line.monthlyUsd, 0),
      lines,
      assumptions: [
        `engine=${engine}, availability=${availability} (Regional implies HA pricing)`,
        `instance sized at ${vcpu} vCPU + ${ramGib} GiB RAM, billed ${HOURS_PER_MONTH} h/month`,
        `${storageGib} GiB SSD (Standard) storage at $/GiB.mo`,
        'base Cloud SQL Enterprise edition; excludes Enterprise Plus, network egress, backups, IPs and licensing',
      ],
    };
  }
}
