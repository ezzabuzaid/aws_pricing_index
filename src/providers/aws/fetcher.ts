import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FetchOptions } from '../../core/types.ts';

const BASE_URL = 'https://pricing.us-east-1.amazonaws.com';
const MAX_CONCURRENT = 10;
const RETRY_ATTEMPTS = 3;
const RETRY_DELAY = 1000;

interface Offer {
  currentRegionIndexUrl?: string;
}

interface RegionEntry {
  regionCode: string;
  currentVersionUrl: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url: string): Promise<any> {
  for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
      return await res.json();
    } catch (error) {
      if (attempt === RETRY_ATTEMPTS) throw error;
      await sleep(RETRY_DELAY * attempt);
    }
  }
}

export async function fetchAwsPricing(opts: FetchOptions): Promise<void> {
  const awsDir = join(opts.dataDir, 'aws');
  const index = JSON.parse(await readFile(join(awsDir, 'index.json'), 'utf8')) as { offers: Record<string, Offer> };

  const services = Object.entries(index.offers).filter(([, offer]) => offer.currentRegionIndexUrl);
  console.log(`Fetching AWS pricing for ${services.length} services...`);

  let done = 0;
  for (const [service, offer] of services) {
    const regionIndex = (await fetchJson(`${BASE_URL}${offer.currentRegionIndexUrl}`)) as {
      regions: Record<string, RegionEntry>;
    };
    const regions = Object.values(regionIndex.regions);

    for (let i = 0; i < regions.length; i += MAX_CONCURRENT) {
      const batch = regions.slice(i, i + MAX_CONCURRENT);
      await Promise.allSettled(
        batch.map(async (region) => {
          const data = await fetchJson(`${BASE_URL}${region.currentVersionUrl}`);
          const dir = join(awsDir, region.regionCode);
          await mkdir(dir, { recursive: true });
          await writeFile(join(dir, `${service}.json`), JSON.stringify(data, null, 2));
        }),
      );
      await sleep(500);
    }
    console.log(`  ${++done}/${services.length}: ${service}`);
  }
  console.log('AWS fetch done.');
}
