import { connect, disconnect, query, queryOne } from './db.ts';

// Major AWS regions to keep (standard regions, not local/wavelength zones)
const MAJOR_REGIONS = [
  // US & Canada
  'us-east-1',
  'us-east-2',
  'us-west-1',
  'us-west-2',
  'ca-central-1',
  'ca-west-1',

  // Europe
  'eu-west-1',
  'eu-west-2',
  'eu-west-3',
  'eu-central-1',
  'eu-central-2',
  'eu-north-1',
  'eu-south-1',
  'eu-south-2',
  'il-central-1',

  // Middle East & Africa
  'af-south-1',
  'me-south-1',
  'me-central-1',

  // Asia Pacific
  'ap-east-1',
  'ap-east-2',
  'ap-south-1',
  'ap-south-2',
  'ap-southeast-1',
  'ap-southeast-2',
  'ap-southeast-3',
  'ap-southeast-4',
  'ap-southeast-5',
  'ap-southeast-7',
  'ap-northeast-1',
  'ap-northeast-2',
  'ap-northeast-3',

  // South America
  'sa-east-1',
  'mx-central-1',

  // GovCloud (optional, keeping for completeness)
  'us-gov-east-1',
  'us-gov-west-1',

  // Global services pseudo-region
  'aws-global',
];

async function getTableSizes(): Promise<void> {
  const sizeQuery = `
    SELECT
      relname as table_name,
      pg_size_pretty(pg_total_relation_size(relid)) as total_size,
      pg_total_relation_size(relid) as size_bytes
    FROM pg_catalog.pg_statio_user_tables
    ORDER BY pg_total_relation_size(relid) DESC;
  `;

  const results = await query<{
    table_name: string;
    total_size: string;
    size_bytes: number;
  }>(sizeQuery);

  console.log('\nTable sizes:');
  let totalBytes = 0;
  for (const row of results) {
    console.log(`  ${row.table_name}: ${row.total_size}`);
    totalBytes += row.size_bytes;
  }
  console.log(`\nTotal database size: ${(totalBytes / 1024 / 1024 / 1024).toFixed(2)} GB`);
}

async function getRegionStats(): Promise<void> {
  const stats = await query<{ regionCode: string; productCount: number }>(
    `SELECT "regionCode", COUNT(*) as "productCount" FROM "Product" GROUP BY "regionCode" ORDER BY "productCount" DESC`
  );

  const majorCount = stats.filter((s) => MAJOR_REGIONS.includes(s.regionCode));
  const nonMajorCount = stats.filter((s) => !MAJOR_REGIONS.includes(s.regionCode));

  console.log('\nRegion statistics:');
  console.log(`  Major regions: ${majorCount.length} (${majorCount.reduce((sum, s) => sum + Number(s.productCount), 0).toLocaleString()} products)`);
  console.log(`  Non-major regions: ${nonMajorCount.length} (${nonMajorCount.reduce((sum, s) => sum + Number(s.productCount), 0).toLocaleString()} products)`);

  if (nonMajorCount.length > 0) {
    console.log('\n  Non-major regions to be removed:');
    for (const region of nonMajorCount.slice(0, 10)) {
      console.log(`    ${region.regionCode}: ${Number(region.productCount).toLocaleString()} products`);
    }
    if (nonMajorCount.length > 10) {
      console.log(`    ... and ${nonMajorCount.length - 10} more`);
    }
  }
}

async function cleanupNonMajorRegions(): Promise<void> {
  const regionList = MAJOR_REGIONS.map((r) => `'${r}'`).join(', ');

  console.log('\nStep 1: Deleting TermAttribute for non-major regions...');
  const termAttrResult = await query(
    `DELETE FROM "TermAttribute" WHERE "pricingTermId" IN (
      SELECT pt.id FROM "PricingTerm" pt
      JOIN "Product" p ON pt."productId" = p.id
      WHERE p."regionCode" NOT IN (${regionList})
    )`
  );
  console.log(`  Deleted TermAttribute records`);

  console.log('\nStep 2: Deleting PriceDimension for non-major regions...');
  const priceDimResult = await query(
    `DELETE FROM "PriceDimension" WHERE "pricingTermId" IN (
      SELECT pt.id FROM "PricingTerm" pt
      JOIN "Product" p ON pt."productId" = p.id
      WHERE p."regionCode" NOT IN (${regionList})
    )`
  );
  console.log(`  Deleted PriceDimension records`);

  console.log('\nStep 3: Deleting PricingTerm for non-major regions...');
  const pricingTermResult = await query(
    `DELETE FROM "PricingTerm" WHERE "productId" IN (
      SELECT id FROM "Product" WHERE "regionCode" NOT IN (${regionList})
    )`
  );
  console.log(`  Deleted PricingTerm records`);

  console.log('\nStep 4: Deleting ProductAttribute for non-major regions...');
  const prodAttrResult = await query(
    `DELETE FROM "ProductAttribute" WHERE "productId" IN (
      SELECT id FROM "Product" WHERE "regionCode" NOT IN (${regionList})
    )`
  );
  console.log(`  Deleted ProductAttribute records`);

  console.log('\nStep 5: Deleting Product for non-major regions...');
  const productResult = await query(
    `DELETE FROM "Product" WHERE "regionCode" NOT IN (${regionList})`
  );
  console.log(`  Deleted Product records`);

  console.log('\nStep 6: Deleting unused Region records...');
  const regionResult = await query(
    `DELETE FROM "Region" WHERE "regionCode" NOT IN (${regionList})`
  );
  console.log(`  Deleted Region records`);
}

async function vacuumDatabase(): Promise<void> {
  console.log('\nRunning VACUUM FULL to reclaim space (this may take a while)...');
  await query('VACUUM FULL');
  console.log('  VACUUM FULL completed');
}

async function main(): Promise<void> {
  console.log('='.repeat(60));
  console.log('AWS Pricing Database - Region Cleanup');
  console.log('='.repeat(60));
  console.log(`\nKeeping ${MAJOR_REGIONS.length} major regions`);

  try {
    await connect();
    console.log('Database connected');

    // Show current state
    console.log('\n--- BEFORE CLEANUP ---');
    await getTableSizes();
    await getRegionStats();

    // Perform cleanup
    console.log('\n--- PERFORMING CLEANUP ---');
    await cleanupNonMajorRegions();

    // Vacuum to reclaim space
    await vacuumDatabase();

    // Show final state
    console.log('\n--- AFTER CLEANUP ---');
    await getTableSizes();
    await getRegionStats();

    console.log('\n' + '='.repeat(60));
    console.log('Cleanup completed successfully!');
    console.log('='.repeat(60));
  } catch (error) {
    console.error('Error during cleanup:', error);
    process.exit(1);
  } finally {
    await disconnect();
  }
}

main().catch(console.error);
