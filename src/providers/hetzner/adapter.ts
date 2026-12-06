import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CanonicalProduct } from '../../core/types.ts';

interface Amount {
  net?: string;
  gross?: string;
}

interface LocationPrice {
  location: string;
  price_hourly?: Amount;
  price_monthly?: Amount;
  included_traffic?: number;
  price_per_tb_traffic?: Amount;
}

interface LocationMeta {
  name: string;
  available?: boolean;
  recommended?: boolean;
  deprecation?: { announced?: string; unavailable_after?: string } | null;
}

interface ServerType {
  name: string;
  description?: string;
  cores: number;
  memory: number;
  disk: number;
  cpu_type?: string;
  storage_type?: string;
  architecture?: string;
  category?: string;
  deprecated?: boolean;
  prices: LocationPrice[];
  locations?: LocationMeta[];
}

interface LoadBalancerType {
  name: string;
  description?: string;
  max_connections?: number;
  max_services?: number;
  max_targets?: number;
  max_assigned_certificates?: number;
  prices: LocationPrice[];
}

type Attr = { name: string; value: string; dataType: string };

function net(amount: Amount | undefined): number | null {
  const parsed = amount?.net == null ? null : Number.parseFloat(amount.net);
  return parsed != null && Number.isFinite(parsed) ? parsed : null;
}

function attribute(name: string, value: unknown): Attr | null {
  if (value == null || value === '') return null;
  const str = String(value);
  return { name, value: str, dataType: typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'boolean' : 'string' };
}

function defined<T>(items: (T | null)[]): T[] {
  return items.filter((item): item is T => item != null);
}

function locationPrices(sku: string, entries: LocationPrice[], currency: string, meta?: Map<string, LocationMeta>) {
  return entries.flatMap((entry) => {
    const termAttributes: Record<string, string> = {};
    if (entry.included_traffic != null) termAttributes.includedTrafficBytes = String(entry.included_traffic);
    const perTb = net(entry.price_per_tb_traffic);
    if (perTb != null) termAttributes.pricePerTbTraffic = String(perTb);
    const locMeta = meta?.get(entry.location);
    if (locMeta) {
      if (locMeta.available != null) termAttributes.available = String(locMeta.available);
      if (locMeta.recommended != null) termAttributes.recommended = String(locMeta.recommended);
      if (locMeta.deprecation?.unavailable_after) termAttributes.unavailableAfter = locMeta.deprecation.unavailable_after;
    }
    const units: [string, Amount | undefined][] = [['h', entry.price_hourly], ['mo', entry.price_monthly]];
    return defined(
      units.map(([unit, amount]) => {
        const value = net(amount);
        if (value == null) return null;
        return {
          regionCode: entry.location,
          termType: 'OnDemand',
          offerTermCode: sku,
          rateCode: `${sku}-${entry.location}-${unit}`,
          description: null,
          beginRange: null,
          endRange: null,
          unit,
          pricePerUnit: value,
          currency,
          effectiveDate: null,
          termAttributes: Object.keys(termAttributes).length ? termAttributes : undefined,
        };
      }),
    );
  });
}

function globalGbMonthProduct(sku: string, displayName: string, amount: Amount | undefined, currency: string): CanonicalProduct | null {
  const value = net(amount);
  if (value == null) return null;
  return {
    sku,
    serviceCode: sku,
    serviceDisplayName: displayName,
    productFamily: 'Storage',
    description: null,
    category: 'storage',
    attributes: [],
    prices: [{
      regionCode: 'global',
      termType: 'OnDemand',
      offerTermCode: sku,
      rateCode: `${sku}-global-gbmo`,
      description: null,
      beginRange: null,
      endRange: null,
      unit: 'GB.mo',
      pricePerUnit: value,
      currency,
      effectiveDate: null,
    }],
  };
}

async function readJson(dir: string, file: string): Promise<any | null> {
  try {
    return JSON.parse(await readFile(join(dir, file), 'utf8'));
  } catch {
    return null;
  }
}

export async function* hetznerNormalize(hetznerDir: string): AsyncIterable<CanonicalProduct> {
  const pricing = (await readJson(hetznerDir, 'pricing.json'))?.pricing;
  const currency: string = pricing?.currency ?? 'EUR';

  const serverTypes = (await readJson(hetznerDir, 'server-types.json'))?.server_types as ServerType[] | undefined;
  if (!serverTypes) throw new Error(`No hetzner/server-types.json — run the fetch step first (needs HCLOUD_TOKEN)`);

  for (const type of serverTypes) {
    const meta = new Map((type.locations ?? []).map((l) => [l.name, l]));
    yield {
      sku: `server:${type.name}`,
      serviceCode: 'server',
      serviceDisplayName: 'Hetzner Cloud Server',
      productFamily: type.cpu_type === 'dedicated' ? 'Dedicated vCPU Instance' : 'Shared vCPU Instance',
      description: type.description ?? null,
      category: 'compute',
      vcpu: type.cores ?? null,
      memoryGb: type.memory ?? null,
      attributes: defined([
        attribute('name', type.name),
        attribute('cores', type.cores),
        attribute('memoryGb', type.memory),
        attribute('diskGb', type.disk),
        attribute('cpuType', type.cpu_type),
        attribute('storageType', type.storage_type),
        attribute('architecture', type.architecture),
        attribute('hetznerCategory', type.category),
        attribute('deprecated', type.deprecated ?? false),
      ]),
      prices: locationPrices(`server:${type.name}`, type.prices ?? [], currency, meta),
    };
  }

  const lbTypes = (await readJson(hetznerDir, 'load-balancer-types.json'))?.load_balancer_types as LoadBalancerType[] | undefined;
  for (const type of lbTypes ?? []) {
    yield {
      sku: `load_balancer:${type.name}`,
      serviceCode: 'load_balancer',
      serviceDisplayName: 'Hetzner Load Balancer',
      productFamily: 'Load Balancer',
      description: type.description ?? null,
      category: 'network',
      attributes: defined([
        attribute('name', type.name),
        attribute('maxConnections', type.max_connections),
        attribute('maxServices', type.max_services),
        attribute('maxTargets', type.max_targets),
        attribute('maxAssignedCertificates', type.max_assigned_certificates),
      ]),
      prices: locationPrices(`load_balancer:${type.name}`, type.prices ?? [], currency),
    };
  }

  if (!pricing) return;

  const volume = globalGbMonthProduct('volume', 'Hetzner Volume', pricing.volume?.price_per_gb_month, currency);
  if (volume) yield volume;
  const image = globalGbMonthProduct('image', 'Hetzner Image / Snapshot', pricing.image?.price_per_gb_month, currency);
  if (image) yield image;

  for (const ip of pricing.primary_ips ?? []) {
    yield {
      sku: `primary_ip:${ip.type}`,
      serviceCode: 'primary_ip',
      serviceDisplayName: 'Hetzner Primary IP',
      productFamily: 'Network',
      description: null,
      category: 'network',
      attributes: defined([attribute('ipType', ip.type)]),
      prices: locationPrices(`primary_ip:${ip.type}`, ip.prices ?? [], currency),
    };
  }

  for (const ip of pricing.floating_ips ?? []) {
    yield {
      sku: `floating_ip:${ip.type}`,
      serviceCode: 'floating_ip',
      serviceDisplayName: 'Hetzner Floating IP',
      productFamily: 'Network',
      description: null,
      category: 'network',
      attributes: defined([attribute('ipType', ip.type)]),
      prices: locationPrices(`floating_ip:${ip.type}`, ip.prices ?? [], currency),
    };
  }

  const backupPct = pricing.server_backup?.percentage == null ? null : Number.parseFloat(pricing.server_backup.percentage);
  if (backupPct != null && Number.isFinite(backupPct)) {
    yield {
      sku: 'server_backup',
      serviceCode: 'server_backup',
      serviceDisplayName: 'Hetzner Server Backup',
      productFamily: 'Backup',
      description: null,
      category: 'storage',
      attributes: [],
      prices: [{
        regionCode: 'global',
        termType: 'OnDemand',
        offerTermCode: 'server_backup',
        rateCode: 'server_backup-global-pct',
        description: 'Backup surcharge as a percentage of server price',
        beginRange: null,
        endRange: null,
        unit: 'percent',
        pricePerUnit: backupPct,
        currency,
        effectiveDate: null,
      }],
    };
  }
}
