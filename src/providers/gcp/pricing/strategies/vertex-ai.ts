import type { RawSku, EstimateSpec, EstimateResult, EstimateLine } from '../types.ts';
import { ServicePricingStrategy } from '../strategy.ts';
import { skuRegions, skuUnitPriceUsd, skuUsageType, HOURS_PER_MONTH } from '../sku.ts';

// Vertex AI (C7E2-9256-1C43). The catalog is one big AiPlatform family (~8.2k SKUs):
// prediction/training compute priced per machine Core ($/h) + Ram ($/GiB.h), GPU
// accelerators ($/h), plus token/image/character generative SKUs (count) and storage (GiBy.mo).
export class VertexAiPricing extends ServicePricingStrategy {
  readonly serviceId = 'C7E2-9256-1C43';
  readonly serviceName = 'Vertex AI';

  // Keep priced SKUs; drop entries with no usable rate.
  protected isRelevant(sku: RawSku): boolean {
    return skuUnitPriceUsd(sku) > 0;
  }

  // Monthly online-prediction deployment: machineFamily Core + Ram (+ optional GPU),
  // each metered hourly and held for HOURS_PER_MONTH across `replicas` nodes.
  // spec keys:
  //   region        GCP region id, e.g. 'us-central1' (required)
  //   machineFamily machine series, e.g. 'N1','E2','C2','N2','G2','A3 Mega' (default 'N1')
  //   vcpus         vCPU cores per replica (default 4)
  //   ramGib        RAM GiB per replica (default 15)
  //   gpu           accelerator description fragment, e.g. 'Nvidia Tesla T4' (optional)
  //   gpuCount      accelerators per replica (default 1 when gpu set)
  //   replicas      number of serving nodes (default 1)
  estimate(spec: EstimateSpec): EstimateResult {
    const region = spec.region;
    const machineFamily = (spec.machineFamily as string) ?? 'N1';
    const vcpus = (spec.vcpus as number) ?? 4;
    const ramGib = (spec.ramGib as number) ?? 15;
    const gpu = spec.gpu as string | undefined;
    const gpuCount = (spec.gpuCount as number) ?? 1;
    const replicas = (spec.replicas as number) ?? 1;

    const coreSku = this.findPredictionCompute(machineFamily, 'Core', region);
    const ramSku = this.findPredictionCompute(machineFamily, 'Ram', region);
    if (!coreSku || !ramSku) {
      throw new Error(
        `Vertex AI: no prediction Core/Ram SKU for "${machineFamily}" in ${region}`,
      );
    }

    const corePrice = skuUnitPriceUsd(coreSku);
    const ramPrice = skuUnitPriceUsd(ramSku);
    const monthFactor = HOURS_PER_MONTH * replicas;

    const lines: EstimateLine[] = [
      {
        label: `${machineFamily} vCPU`,
        quantity: vcpus * monthFactor,
        unit: 'vCPU-hour',
        unitPriceUsd: corePrice,
        monthlyUsd: corePrice * vcpus * monthFactor,
      },
      {
        label: `${machineFamily} RAM`,
        quantity: ramGib * monthFactor,
        unit: 'GiB-hour',
        unitPriceUsd: ramPrice,
        monthlyUsd: ramPrice * ramGib * monthFactor,
      },
    ];

    const assumptions: string[] = [
      'Online prediction compute held 730 h/month per replica (always-on serving).',
      `machineFamily=${machineFamily}, vcpus=${vcpus}, ramGib=${ramGib}, replicas=${replicas}.`,
      'Excludes generative (token/image) and storage SKUs; on-demand machine rates only.',
    ];

    if (gpu) {
      const gpuSku = this.findPredictionGpu(gpu, region);
      if (!gpuSku) throw new Error(`Vertex AI: no prediction GPU SKU for "${gpu}" in ${region}`);
      const gpuPrice = skuUnitPriceUsd(gpuSku);
      lines.push({
        label: `GPU ${gpu}`,
        quantity: gpuCount * monthFactor,
        unit: 'GPU-hour',
        unitPriceUsd: gpuPrice,
        monthlyUsd: gpuPrice * gpuCount * monthFactor,
      });
      assumptions.push(`gpu=${gpu}, gpuCount=${gpuCount} per replica.`);
    }

    const monthlyUsd = lines.reduce((sum, line) => sum + line.monthlyUsd, 0);
    return { serviceId: this.serviceId, serviceName: this.serviceName, region, monthlyUsd, lines, assumptions };
  }

  private findPredictionCompute(family: string, kind: 'Core' | 'Ram', region: string): RawSku | undefined {
    const pattern = new RegExp(`Prediction ${escapeRe(family)} (Predefined )?Instance ${kind}`, 'i');
    return this.service.skus.find(
      (sku) =>
        skuUsageType(sku) === 'OnDemand' &&
        skuRegions(sku).includes(region) &&
        sku.description.includes('Online/Batch Prediction') &&
        !/management fee/i.test(sku.description) &&
        pattern.test(sku.description),
    );
  }

  private findPredictionGpu(name: string, region: string): RawSku | undefined {
    return this.service.skus.find(
      (sku) =>
        skuUsageType(sku) === 'OnDemand' &&
        skuRegions(sku).includes(region) &&
        sku.description.includes('Online/Batch Prediction') &&
        sku.description.includes(name) &&
        sku.description.includes('GPU') &&
        !/management fee/i.test(sku.description),
    );
  }
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
