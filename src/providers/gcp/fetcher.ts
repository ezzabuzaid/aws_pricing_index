import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { FetchOptions } from '../../core/types.ts';
import { CORE_SERVICES, serviceSlug } from './services.ts';

const execFileAsync = promisify(execFile);

const BASE = 'https://cloudbilling.googleapis.com/v1';
const QUOTA_PROJECT = process.env.GCP_PROJECT ?? 'january-9f554';
const API_KEY = process.env.GCP_API_KEY;
const MAX_CONCURRENT = 8;
const RETRY_ATTEMPTS = 3;
const RETRY_DELAY = 1000;
const PAGE_SIZE = 5000;

interface Service {
  serviceId: string;
  displayName: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function authHeaders(): Promise<Record<string, string>> {
  if (API_KEY) return {};
  const { stdout } = await execFileAsync('gcloud', ['auth', 'print-access-token']);
  return { Authorization: `Bearer ${stdout.trim()}`, 'x-goog-user-project': QUOTA_PROJECT };
}

function withKey(url: string): string {
  if (!API_KEY) return url;
  return `${url}${url.includes('?') ? '&' : '?'}key=${API_KEY}`;
}

async function apiGet(url: string, headers: Record<string, string>): Promise<any> {
  for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(withKey(url), { headers });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}: ${(await res.text()).slice(0, 200)}`);
      return await res.json();
    } catch (error) {
      if (attempt === RETRY_ATTEMPTS) throw error;
      await sleep(RETRY_DELAY * attempt);
    }
  }
}

async function listAll<T>(path: string, key: string, headers: Record<string, string>): Promise<T[]> {
  const out: T[] = [];
  let pageToken = '';
  do {
    const url = `${BASE}/${path}?pageSize=${PAGE_SIZE}${pageToken ? `&pageToken=${pageToken}` : ''}`;
    const data = await apiGet(url, headers);
    out.push(...(data[key] ?? []));
    pageToken = data.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

function resolveTargets(all: Service[], scope: string | undefined): { service: Service; fileBase: string }[] {
  const slugById = new Map(CORE_SERVICES.map((s) => [s.id, serviceSlug(s.name)]));
  const byId = new Map(all.map((s) => [s.serviceId, s]));

  if (scope === 'all') {
    return all.map((service) => ({ service, fileBase: slugById.get(service.serviceId) ?? service.serviceId }));
  }
  const ids = scope ? scope.split(',').map((s) => s.trim()).filter(Boolean) : CORE_SERVICES.map((s) => s.id);
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) console.warn(`⚠️  ${missing.length} configured service id(s) not in catalog: ${missing.join(', ')}`);
  return ids
    .filter((id) => byId.has(id))
    .map((id) => ({ service: byId.get(id)!, fileBase: slugById.get(id) ?? id }));
}

export async function fetchGcpCatalog(opts: FetchOptions): Promise<void> {
  const gcpDir = join(opts.dataDir, 'gcp');
  const headers = await authHeaders();
  await mkdir(gcpDir, { recursive: true });

  console.log(`Fetching GCP service list (quota project: ${QUOTA_PROJECT})...`);
  const services = await listAll<Service>('services', 'services', headers);
  await writeFile(
    join(gcpDir, 'index.json'),
    JSON.stringify({ fetchedAt: new Date().toISOString(), count: services.length, services }, null, 2),
  );

  const targets = resolveTargets(services, opts.scope);
  console.log(`Fetching SKUs for ${targets.length} services (${opts.scope ?? 'curated'})...`);

  let done = 0;
  let totalSkus = 0;
  const failures: { serviceId: string; error: string }[] = [];

  for (let i = 0; i < targets.length; i += MAX_CONCURRENT) {
    const batch = targets.slice(i, i + MAX_CONCURRENT);
    await Promise.all(
      batch.map(async ({ service, fileBase }) => {
        try {
          const skus = await listAll(`services/${service.serviceId}/skus`, 'skus', headers);
          await writeFile(
            join(gcpDir, `${fileBase}.json`),
            JSON.stringify(
              { serviceId: service.serviceId, displayName: service.displayName, fetchedAt: new Date().toISOString(), skuCount: skus.length, skus },
              null,
              2,
            ),
          );
          totalSkus += skus.length;
        } catch (error) {
          failures.push({ serviceId: service.serviceId, error: String(error) });
        } finally {
          done++;
        }
      }),
    );
    console.log(`  services ${done}/${targets.length} | skus ${totalSkus} | failures ${failures.length}`);
  }

  console.log(`GCP fetch done: ${totalSkus} SKUs across ${targets.length - failures.length} services.`);
  if (failures.length) console.warn(`${failures.length} services failed.`);
}
