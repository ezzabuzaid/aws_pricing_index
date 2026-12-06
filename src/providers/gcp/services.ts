// Curated GCP services whose list prices we snapshot via the Cloud Billing Catalog API.
// To add a service: append one line below. Find its id in `gcp/index.json` (serviceId by displayName),
// or run: node -e "require('./gcp/index.json').services.filter(s=>s.displayName.includes('YOUR NAME')).forEach(s=>console.log(s.serviceId,s.displayName))"
//
// The fetcher uses this list by default. Override per-run with:
//   GCP_SERVICES=<id>,<id>   ad-hoc subset
//   GCP_SERVICES=all         every public service (incl. Marketplace; large)

import type { CanonicalCategory } from '../../core/types.ts';

export interface GcpService {
  id: string;
  name: string;
  category: CanonicalCategory;
}

export const CORE_SERVICES: GcpService[] = [
  { id: '6F81-5844-456A', name: 'Compute Engine', category: 'compute' },
  { id: '9662-B51E-5089', name: 'Cloud SQL', category: 'database' },
  { id: '24E6-581D-38E5', name: 'BigQuery', category: 'database' },
  { id: '95FF-2EF5-5EA1', name: 'Cloud Storage', category: 'storage' },
  { id: 'CCD8-9BF1-090E', name: 'Kubernetes Engine', category: 'compute' },
  { id: '152E-C115-5142', name: 'Cloud Run', category: 'serverless' },
  { id: 'E505-1604-58F8', name: 'Networking', category: 'network' },
  { id: '5490-F7B7-8DF6', name: 'Cloud Logging', category: 'observability' },
  { id: '58CD-E7C3-72CA', name: 'Cloud Monitoring', category: 'observability' },
  { id: 'C7E2-9256-1C43', name: 'Vertex AI', category: 'ai' },
  { id: 'CC63-0873-48FD', name: 'Cloud Spanner', category: 'database' },
  { id: 'A2B5-E0F1-B0F3', name: 'Cloud Memorystore', category: 'database' },
  { id: 'A1E8-BE35-7EBC', name: 'Cloud Pub/Sub', category: 'messaging' },
  { id: '149C-F9EC-3994', name: 'Artifact Registry', category: 'devtools' },
  { id: 'EE82-7A5E-871C', name: 'Secret Manager', category: 'security' },
  { id: '8B5D-EF7D-EB12', name: 'Cloud Build', category: 'devtools' },
  { id: 'FA26-5236-B8B5', name: 'Cloud DNS', category: 'network' },
  { id: 'EE2F-D110-890C', name: 'Cloud Key Management Service', category: 'security' },
  { id: 'AEFD-7695-64FA', name: 'Gemini API', category: 'ai' },
];

export const CATEGORY_BY_SERVICE_ID: Record<string, CanonicalCategory> = Object.fromEntries(
  CORE_SERVICES.map((service) => [service.id, service.category]),
);

export function serviceSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}
