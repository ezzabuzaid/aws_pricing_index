import { mkdir, readFile, writeFile } from 'fs/promises';
import { join } from 'path';

const AWS_PRICING_BASE_URL = 'https://pricing.us-east-1.amazonaws.com';
const AWS_FOLDER = join(process.cwd(), 'aws');
const INDEX_FILE = join(AWS_FOLDER, 'index.json');
const MAX_CONCURRENT_REQUESTS = 10;
const RETRY_ATTEMPTS = 3;
const RETRY_DELAY = 1000;

interface AwsOffer {
  offerCode?: string;
  versionIndexUrl?: string;
  currentVersionUrl?: string;
  currentRegionIndexUrl?: string;
}

interface RegionData {
  regionCode: string;
  currentVersionUrl: string;
}

interface RegionIndex {
  formatVersion?: string;
  disclaimer?: string;
  publicationDate?: string;
  regions: Record<string, RegionData>;
}

interface IndexData {
  offers: Record<string, AwsOffer>;
}

interface FetchResult {
  service: string;
  region: string;
  success: boolean;
  error?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Fetch with retry logic
async function fetchWithRetry(
  url: string,
  attempts = RETRY_ATTEMPTS,
): Promise<any> {
  for (let i = 0; i < attempts; i++) {
    try {
      console.log(`Fetching: ${url} (attempt ${i + 1})`);
      const response = await fetch(url);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.warn(`Attempt ${i + 1} failed for ${url}:`, error);

      if (i === attempts - 1) {
        throw error;
      }

      await sleep(RETRY_DELAY * (i + 1));
    }
  }
}

// Save pricing data to file
async function savePricingData(
  region: string,
  service: string,
  data: any,
): Promise<void> {
  const regionDir = join(AWS_FOLDER, region);
  await mkdir(regionDir, { recursive: true });

  const fileName = `${service}.json`;
  const filePath = join(regionDir, fileName);

  await writeFile(filePath, JSON.stringify(data, null, 2));
  console.log(`✅ Saved: ${filePath}`);
}

// Fetch pricing data for a specific service and region
async function fetchServiceRegionPricing(
  service: string,
  regionCode: string,
  currentVersionUrl: string,
): Promise<FetchResult> {
  try {
    const fullUrl = `${AWS_PRICING_BASE_URL}${currentVersionUrl}`;
    const pricingData = await fetchWithRetry(fullUrl);

    await savePricingData(regionCode, service, pricingData);

    return {
      service,
      region: regionCode,
      success: true,
    };
  } catch (error: any) {
    console.error(
      `❌ Failed to fetch ${service} pricing for ${regionCode}:`,
      error.message,
    );
    return {
      service,
      region: regionCode,
      success: false,
      error: error.message,
    };
  }
}

// Fetch all regions for a service
async function fetchServiceRegions(
  service: string,
  regionIndexUrl: string,
): Promise<FetchResult[]> {
  try {
    console.log(`\n📡 Fetching regions for service: ${service}`);

    const fullUrl = `${AWS_PRICING_BASE_URL}${regionIndexUrl}`;
    const regionIndex: RegionIndex = await fetchWithRetry(fullUrl);

    const regions = Object.values(regionIndex.regions);
    console.log(`Found ${regions.length} regions for ${service}`);

    // Process regions in batches to avoid overwhelming the API
    const results: FetchResult[] = [];

    for (let i = 0; i < regions.length; i += MAX_CONCURRENT_REQUESTS) {
      const batch = regions.slice(i, i + MAX_CONCURRENT_REQUESTS);

      console.log(
        `Processing batch ${Math.floor(i / MAX_CONCURRENT_REQUESTS) + 1} of ${Math.ceil(regions.length / MAX_CONCURRENT_REQUESTS)} for ${service}`,
      );

      const batchPromises = batch.map((region) =>
        fetchServiceRegionPricing(
          service,
          region.regionCode,
          region.currentVersionUrl,
        ),
      );

      const batchResults = await Promise.allSettled(batchPromises);

      for (const result of batchResults) {
        if (result.status === 'fulfilled') {
          results.push(result.value);
        } else {
          console.error(`Batch request failed:`, result.reason);
          results.push({
            service,
            region: 'unknown',
            success: false,
            error: result.reason?.message || 'Unknown error',
          });
        }
      }

      // Small delay between batches
      if (i + MAX_CONCURRENT_REQUESTS < regions.length) {
        await sleep(500);
      }
    }

    return results;
  } catch (error: any) {
    console.error(`❌ Failed to fetch regions for ${service}:`, error.message);
    return [
      {
        service,
        region: 'all',
        success: false,
        error: error.message,
      },
    ];
  }
}

async function processService(
  serviceName: string,
  serviceData: AwsOffer,
): Promise<FetchResult[]> {
  console.log(`\n--- Processing service: ${serviceName} ---`);

  if (!serviceData.currentRegionIndexUrl) {
    console.log(`⚠️  No currentRegionIndexUrl for ${serviceName}, skipping`);
    return [
      {
        service: serviceName,
        region: 'all',
        success: false,
        error: 'No region index URL available',
      },
    ];
  }

  return await fetchServiceRegions(
    serviceName,
    serviceData.currentRegionIndexUrl,
  );
}

// Handle process termination gracefully
process.on('SIGINT', () => {
  console.log('\n⚠️  Process interrupted by user');
  process.exit(0);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('❌ Unhandled Rejection at:', promise, 'reason:', reason);
  process.exit(1);
});

try {
  console.log('🚀 Starting AWS pricing data fetch...');
  console.log(`📂 AWS folder: ${AWS_FOLDER}`);
  console.log(`📄 Index file: ${INDEX_FILE}`);

  // Read the index.json file
  console.log('📖 Reading index file...');
  const indexData: IndexData = JSON.parse(await readFile(INDEX_FILE, 'utf-8'));

  // Filter services that have currentRegionIndexUrl
  const servicesWithRegions = Object.entries(indexData.offers)
    .filter(([, offer]) => offer.currentRegionIndexUrl)
    .map(([serviceName, offer]) => ({
      service: serviceName,
      offer,
    }));

  console.log(
    `\n📊 Found ${servicesWithRegions.length} services with region pricing data`,
  );

  // Process each service
  const allResults: FetchResult[] = [];
  let processedServices = 0;

  for (const { service, offer } of servicesWithRegions) {
    console.log(
      `\n⏳ Processing service ${++processedServices}/${servicesWithRegions.length}: ${service}`,
    );

    const serviceResults = await processService(service, offer);
    allResults.push(...serviceResults);

    // Small delay between services
    await sleep(200);
  }

  // Generate summary
  const successful = allResults.filter((r) => r.success);
  const failed = allResults.filter((r) => !r.success);

  console.log('\n📈 SUMMARY');
  console.log('==================');
  console.log(`✅ Successful downloads: ${successful.length}`);
  console.log(`❌ Failed downloads: ${failed.length}`);
  console.log(`📁 Total files created: ${successful.length}`);

  // Group by region
  const byRegion = successful.reduce(
    (acc, result) => {
      if (!acc[result.region]) acc[result.region] = 0;
      acc[result.region]++;
      return acc;
    },
    {} as Record<string, number>,
  );

  console.log('\n📍 Files by region:');
  Object.entries(byRegion)
    .sort(([, a], [, b]) => b - a)
    .forEach(([region, count]) => {
      console.log(`  ${region}: ${count} files`);
    });

  if (failed.length > 0) {
    console.log('\n❌ Failed downloads:');
    failed.forEach((result) => {
      console.log(`  ${result.service} (${result.region}): ${result.error}`);
    });
  }

  // Save summary to file
  const summary = {
    timestamp: new Date().toISOString(),
    totalServices: servicesWithRegions.length,
    successfulDownloads: successful.length,
    failedDownloads: failed.length,
    regionStats: byRegion,
    failures: failed,
  };

  await writeFile(
    join(AWS_FOLDER, 'fetch-summary.json'),
    JSON.stringify(summary, null, 2),
  );
  console.log(
    `\n💾 Summary saved to ${join(AWS_FOLDER, 'fetch-summary.json')}`,
  );

  console.log('\n🎉 AWS pricing data fetch completed!');
} catch (error: any) {
  console.error('💥 Fatal error:', error);
  process.exit(1);
}
