// Factory / Registry: resolve a per-service pricing Strategy by serviceId and load its gcp/ snapshot.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServiceFile } from './types.ts';
import { ServicePricingStrategy } from './strategy.ts';

import { ComputeEnginePricing } from './strategies/compute-engine.ts';
import { CloudSqlPricing } from './strategies/cloud-sql.ts';
import { BigQueryPricing } from './strategies/bigquery.ts';
import { CloudStoragePricing } from './strategies/cloud-storage.ts';
import { KubernetesEnginePricing } from './strategies/kubernetes-engine.ts';
import { CloudRunPricing } from './strategies/cloud-run.ts';
import { NetworkingPricing } from './strategies/networking.ts';
import { CloudLoggingPricing } from './strategies/cloud-logging.ts';
import { CloudMonitoringPricing } from './strategies/cloud-monitoring.ts';
import { VertexAiPricing } from './strategies/vertex-ai.ts';
import { CloudSpannerPricing } from './strategies/cloud-spanner.ts';
import { CloudMemorystorePricing } from './strategies/cloud-memorystore.ts';
import { CloudPubSubPricing } from './strategies/cloud-pub-sub.ts';
import { ArtifactRegistryPricing } from './strategies/artifact-registry.ts';
import { SecretManagerPricing } from './strategies/secret-manager.ts';
import { CloudBuildPricing } from './strategies/cloud-build.ts';
import { CloudDnsPricing } from './strategies/cloud-dns.ts';
import { CloudKmsPricing } from './strategies/cloud-key-management-service.ts';
import { GeminiApiPricing } from './strategies/gemini-api.ts';

type StrategyCtor = new (service: ServiceFile) => ServicePricingStrategy;

interface RegistryEntry {
  id: string;
  file: string;
  ctor: StrategyCtor;
}

const ENTRIES: RegistryEntry[] = [
  { id: '6F81-5844-456A', file: 'compute-engine', ctor: ComputeEnginePricing },
  { id: '9662-B51E-5089', file: 'cloud-sql', ctor: CloudSqlPricing },
  { id: '24E6-581D-38E5', file: 'bigquery', ctor: BigQueryPricing },
  { id: '95FF-2EF5-5EA1', file: 'cloud-storage', ctor: CloudStoragePricing },
  { id: 'CCD8-9BF1-090E', file: 'kubernetes-engine', ctor: KubernetesEnginePricing },
  { id: '152E-C115-5142', file: 'cloud-run', ctor: CloudRunPricing },
  { id: 'E505-1604-58F8', file: 'networking', ctor: NetworkingPricing },
  { id: '5490-F7B7-8DF6', file: 'cloud-logging', ctor: CloudLoggingPricing },
  { id: '58CD-E7C3-72CA', file: 'cloud-monitoring', ctor: CloudMonitoringPricing },
  { id: 'C7E2-9256-1C43', file: 'vertex-ai', ctor: VertexAiPricing },
  { id: 'CC63-0873-48FD', file: 'cloud-spanner', ctor: CloudSpannerPricing },
  { id: 'A2B5-E0F1-B0F3', file: 'cloud-memorystore', ctor: CloudMemorystorePricing },
  { id: 'A1E8-BE35-7EBC', file: 'cloud-pub-sub', ctor: CloudPubSubPricing },
  { id: '149C-F9EC-3994', file: 'artifact-registry', ctor: ArtifactRegistryPricing },
  { id: 'EE82-7A5E-871C', file: 'secret-manager', ctor: SecretManagerPricing },
  { id: '8B5D-EF7D-EB12', file: 'cloud-build', ctor: CloudBuildPricing },
  { id: 'FA26-5236-B8B5', file: 'cloud-dns', ctor: CloudDnsPricing },
  { id: 'EE2F-D110-890C', file: 'cloud-key-management-service', ctor: CloudKmsPricing },
  { id: 'AEFD-7695-64FA', file: 'gemini-api', ctor: GeminiApiPricing },
];

const BY_ID = new Map(ENTRIES.map((entry) => [entry.id, entry]));

export const REGISTERED_SERVICE_IDS = ENTRIES.map((entry) => entry.id);

export function loadServiceFile(file: string, gcpDir = join(process.cwd(), 'gcp')): ServiceFile {
  return JSON.parse(readFileSync(join(gcpDir, `${file}.json`), 'utf8')) as ServiceFile;
}

export function getStrategy(serviceId: string, gcpDir = join(process.cwd(), 'gcp')): ServicePricingStrategy {
  const entry = BY_ID.get(serviceId);
  if (!entry) throw new Error(`No pricing strategy registered for serviceId ${serviceId}`);
  return new entry.ctor(loadServiceFile(entry.file, gcpDir));
}

export function allStrategies(gcpDir = join(process.cwd(), 'gcp')): ServicePricingStrategy[] {
  return ENTRIES.map((entry) => new entry.ctor(loadServiceFile(entry.file, gcpDir)));
}
