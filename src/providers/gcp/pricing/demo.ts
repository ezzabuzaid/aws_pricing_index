// End-to-end demo / smoke test of the GCP pricing semantic layer.
// Run: node src/providers/gcp/pricing/demo.ts
import { join } from 'node:path';
import { allStrategies, getStrategy } from './registry.ts';
import type { EstimateSpec } from './types.ts';

const gcpDir = join(process.cwd(), 'gcp');

console.log('=== normalize() across all registered strategies ===');
let totalRows = 0;
for (const strategy of allStrategies(gcpDir)) {
  const rows = strategy.normalize();
  totalRows += rows.length;
  let estimate: string;
  try {
    estimate = `$${strategy.estimate({ region: 'us-central1' }).monthlyUsd}`;
  } catch (error) {
    estimate = String(error).includes('not implemented') ? '—' : 'needs spec';
  }
  console.log(`${strategy.serviceName.padEnd(30)} ${String(rows.length).padStart(6)} rows   estimate(region-only): ${estimate}`);
}
console.log(`TOTAL normalized price rows: ${totalRows}`);

console.log('\n=== concrete estimates (real list prices from gcp/) ===');

const compute = getStrategy('6F81-5844-456A', gcpDir).estimate({
  region: 'us-central1', family: 'E2', vcpus: 4, ramGib: 16, bootDiskGib: 100, diskType: 'Balanced',
} as EstimateSpec);
console.log(`Compute Engine  e2 4vCPU/16GiB + 100GiB Balanced PD : $${compute.monthlyUsd}/mo (${compute.lines.length} lines)`);

const sql = getStrategy('9662-B51E-5089', gcpDir).estimate({
  region: 'us-central1', engine: 'PostgreSQL', availability: 'Regional', vcpu: 4, ramGib: 16, storageGib: 200,
} as EstimateSpec);
console.log(`Cloud SQL       PostgreSQL HA 4vCPU/16GiB/200GiB SSD : $${sql.monthlyUsd}/mo`);

const bq = getStrategy('24E6-581D-38E5', gcpDir).estimate({
  region: 'us-central1', activeStorageGiB: 1000, longTermStorageGiB: 500, queryTiB: 5, streamingGiB: 100,
} as EstimateSpec);
console.log(`BigQuery        1TiB active + 500GiB LT + 5TiB query : $${bq.monthlyUsd}/mo`);
