import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FetchOptions } from '../../core/types.ts';

const BASE = 'https://api.hetzner.cloud/v1';

function token(): string {
  const value = process.env.HCLOUD_TOKEN;
  if (!value) {
    throw new Error('HCLOUD_TOKEN is required to fetch Hetzner pricing (create one at https://console.hetzner.cloud → project → Security → API tokens, read-only is enough)');
  }
  return value;
}

async function apiGet(path: string): Promise<any> {
  const res = await fetch(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token()}` } });
  if (!res.ok) throw new Error(`Hetzner API ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function listAllPages(resource: string): Promise<unknown[]> {
  const out: unknown[] = [];
  let page: number | null = 1;
  while (page) {
    const data = await apiGet(`/${resource}?page=${page}&per_page=50`);
    out.push(...(data[resource] ?? []));
    page = data.meta?.pagination?.next_page ?? null;
  }
  return out;
}

export async function fetchHetznerPricing(opts: FetchOptions): Promise<void> {
  const dir = join(opts.dataDir, 'hetzner');
  await mkdir(dir, { recursive: true });
  const fetchedAt = new Date().toISOString();

  const serverTypes = await listAllPages('server_types');
  await writeFile(join(dir, 'server-types.json'), JSON.stringify({ fetchedAt, server_types: serverTypes }, null, 2));
  console.log(`  server types: ${serverTypes.length}`);

  const loadBalancerTypes = await listAllPages('load_balancer_types');
  await writeFile(join(dir, 'load-balancer-types.json'), JSON.stringify({ fetchedAt, load_balancer_types: loadBalancerTypes }, null, 2));
  console.log(`  load balancer types: ${loadBalancerTypes.length}`);

  const { pricing } = await apiGet('/pricing');
  await writeFile(join(dir, 'pricing.json'), JSON.stringify({ fetchedAt, pricing }, null, 2));
  console.log('  pricing.json (volumes, IPs, images) written');

  console.log(`Hetzner fetch done → ${dir}`);
}
