import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { connect, disconnect, query, queryOne } from './db.ts';
import * as queries from './queries.ts';
import type {
  AWSPricingFile,
  AttributeRecord,
  PriceDimensionRecord,
  PricingTermRecord,
  TermAttributeRecord,
} from './types.ts';
import { ALLOWED_SERVICES, REGION_NAMES, chunk, inferDataType } from './utils.ts';

const AWS_FOLDER = join(process.cwd(), 'aws');
const MAX_CONCURRENT_FILES = 1;
const REGION_CHUNK_SIZE = 1;

async function getRegions(): Promise<string[]> {
  const entries = await readdir(AWS_FOLDER, { withFileTypes: true });
  const allRegions = entries
    .filter((entry) => entry.isDirectory() && entry.name !== 'node_modules')
    .map((entry) => entry.name);

  // Filter to only major regions defined in REGION_NAMES
  const majorRegions = Object.keys(REGION_NAMES);
  return allRegions.filter((region) => majorRegions.includes(region));
}

async function seedRegions(regions: string[]): Promise<void> {
  console.log('Seeding regions...');

  await Promise.all(
    regions.map((regionCode) => {
      const regionName = REGION_NAMES[regionCode] || regionCode;
      const q = queries.upsertRegion(regionCode, regionName);
      return query(q.text, q.values);
    }),
  );

  console.log(`Seeded ${regions.length} regions`);
}

async function processServiceFile(
  regionCode: string,
  fileName: string,
): Promise<number> {
  const filePath = join(AWS_FOLDER, regionCode, fileName);
  const serviceCode = fileName.replace('.json', '');

  try {
    const content = await readFile(filePath, 'utf-8');
    const data: AWSPricingFile = JSON.parse(content);

    if (!data.products || Object.keys(data.products).length === 0) {
      return 0;
    }

    // Upsert service
    const serviceQuery = queries.upsertService(
      data.offerCode || serviceCode,
      data.offerCode || serviceCode,
      data.formatVersion || null,
      data.disclaimer || null,
      data.version || null,
      data.publicationDate ? new Date(data.publicationDate) : null,
    );
    await query(serviceQuery.text, serviceQuery.values);

    // Process all products in batches
    const products = Object.values(data.products);
    console.log(
      `   Processing ${products.length} products for ${regionCode}/${fileName}`,
    );

    for (const list of chunk(products, 500)) {
      await processBatch(
        list,
        data.offerCode || serviceCode,
        regionCode,
        data.terms,
      );
    }

    return products.length;
  } catch (error) {
    console.error(`Error processing ${regionCode}/${fileName}:`, error);
    return 0;
  }
}

async function processBatch(
  products: AWSPricingFile['products'][string][],
  serviceCode: string,
  regionCode: string,
  terms?: AWSPricingFile['terms'],
): Promise<void> {
  console.log(
    `   Processing batch of ${products.length} products in ${regionCode}/${serviceCode}`,
  );

  try {
    // Step 1: Bulk create products, skipping duplicates
    const productsToCreate = products.map((product) => ({
      sku: product.sku,
      serviceCode,
      regionCode,
      productFamily: product.productFamily || null,
    }));

    const bulkProductQuery = queries.bulkInsertProducts(productsToCreate);
    await query(bulkProductQuery.text, bulkProductQuery.values);

    // Step 2: Get all product IDs for the SKUs we just processed
    const productMap = new Map<string, number>();
    const findQuery = queries.findProductsBySkus(
      products.map((p) => p.sku),
      serviceCode,
      regionCode,
    );
    const existingProducts = await query<{ id: number; sku: string }>(
      findQuery.text,
      findQuery.values,
    );

    existingProducts.forEach((p) => productMap.set(p.sku, p.id));

    // Step 3: Bulk create attributes
    const attributesToCreate: AttributeRecord[] = [];

    products.forEach((product) => {
      const productId = productMap.get(product.sku);
      if (!productId || !product.attributes) return;

      Object.entries(product.attributes).forEach(([name, value]) => {
        if (value !== null && value !== undefined && value !== '') {
          attributesToCreate.push({
            productId,
            name,
            value: String(value),
            dataType: inferDataType(String(value)),
          });
        }
      });
    });

    if (attributesToCreate.length > 0) {
      const attrQuery = queries.bulkInsertAttributes(attributesToCreate);
      await query(attrQuery.text, attrQuery.values);
    }

    // Step 4: Process pricing terms for products that have them
    if (terms) {
      const pricingPromises = products
        .map((product) => {
          const productId = productMap.get(product.sku);
          return productId
            ? processPricingTerms(productId, product.sku, terms)
            : null;
        })
        .filter(Boolean);

      await Promise.all(pricingPromises);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `Error processing batch for ${regionCode}/${serviceCode}:`,
      message,
    );
    console.log('   Falling back to individual product processing...');
    await processBatchFallback(products, serviceCode, regionCode, terms);
  }
}

async function processBatchFallback(
  products: AWSPricingFile['products'][string][],
  serviceCode: string,
  regionCode: string,
  terms?: AWSPricingFile['terms'],
): Promise<void> {
  await Promise.all(
    products.map(async (product) => {
      try {
        // Upsert product
        const productQuery = queries.upsertProduct({
          sku: product.sku,
          serviceCode,
          regionCode,
          productFamily: product.productFamily || null,
        });
        const result = await queryOne<{ id: number }>(
          productQuery.text,
          productQuery.values,
        );

        if (!result) return;
        const productId = result.id;

        // Process attributes
        if (product.attributes) {
          const entries = Object.entries(product.attributes).filter(
            ([, value]) =>
              value !== null && value !== undefined && value !== '',
          );

          if (entries.length > 0) {
            await Promise.all(
              entries.map(([name, value]) => {
                const attrQuery = queries.upsertAttribute({
                  productId,
                  name,
                  value: String(value),
                  dataType: inferDataType(String(value)),
                });
                return query(attrQuery.text, attrQuery.values);
              }),
            );
          }
        }

        // Process pricing terms
        if (terms) {
          await processPricingTermsFallback(productId, product.sku, terms);
        }
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`Error processing product ${product.sku}:`, message);
      }
    }),
  );
}

async function processPricingTerms(
  productId: number,
  sku: string,
  terms: AWSPricingFile['terms'],
): Promise<void> {
  if (!terms) return;

  const termsToCreate: PricingTermRecord[] = [];
  const dimensionsToCreate: PriceDimensionRecord[] = [];
  const attributesToCreate: TermAttributeRecord[] = [];

  // Collect all terms to create
  for (const [termType, termData] of Object.entries(terms)) {
    if (!termData || !termData[sku]) continue;

    for (const [, term] of Object.entries(termData[sku])) {
      termsToCreate.push({
        productId,
        termType,
        offerTermCode: term.offerTermCode,
        sku: term.sku,
        effectiveDate: term.effectiveDate ? new Date(term.effectiveDate) : null,
      });
    }
  }

  try {
    // Step 1: Bulk create pricing terms
    if (termsToCreate.length > 0) {
      const termsQuery = queries.bulkInsertPricingTerms(termsToCreate);
      await query(termsQuery.text, termsQuery.values);

      // Step 2: Get the created pricing term IDs
      const findTermsQuery = queries.findPricingTerms(
        productId,
        termsToCreate.map((t) => ({
          termType: t.termType,
          offerTermCode: t.offerTermCode,
        })),
      );
      const createdTerms = await query<{
        id: number;
        termType: string;
        offerTermCode: string;
      }>(findTermsQuery.text, findTermsQuery.values);

      const termMap = new Map<string, number>();
      createdTerms.forEach((term) => {
        const key = `${term.termType}:${term.offerTermCode}`;
        termMap.set(key, term.id);
      });

      // Step 3: Collect dimensions and attributes for bulk creation
      for (const [termType, termData] of Object.entries(terms)) {
        if (!termData || !termData[sku]) continue;

        for (const [, term] of Object.entries(termData[sku])) {
          const key = `${termType}:${term.offerTermCode}`;
          const pricingTermId = termMap.get(key);

          if (!pricingTermId) continue;

          // Collect price dimensions
          if (term.priceDimensions) {
            Object.entries(term.priceDimensions).forEach(
              ([rateCode, dimension]) => {
                const pricePerUnit = Object.values(dimension.pricePerUnit)[0];
                const priceValue = parseFloat(pricePerUnit);

                dimensionsToCreate.push({
                  pricingTermId,
                  rateCode,
                  description: dimension.description || null,
                  beginRange: dimension.beginRange || null,
                  endRange: dimension.endRange || null,
                  unit: dimension.unit,
                  pricePerUnitUsd: isNaN(priceValue) ? null : priceValue,
                  currency: Object.keys(dimension.pricePerUnit)[0] || 'USD',
                  originalPricePerUnit: pricePerUnit,
                });
              },
            );
          }

          // Collect term attributes
          if (term.termAttributes) {
            Object.entries(term.termAttributes).forEach(([name, value]) => {
              attributesToCreate.push({
                pricingTermId,
                attributeName: name,
                attributeValue: value,
              });
            });
          }
        }
      }

      // Step 4: Bulk create dimensions and attributes
      const bulkPromises: Promise<unknown>[] = [];

      if (dimensionsToCreate.length > 0) {
        const dimQuery = queries.bulkInsertPriceDimensions(dimensionsToCreate);
        bulkPromises.push(query(dimQuery.text, dimQuery.values));
      }

      if (attributesToCreate.length > 0) {
        const attrQuery = queries.bulkInsertTermAttributes(attributesToCreate);
        bulkPromises.push(query(attrQuery.text, attrQuery.values));
      }

      await Promise.all(bulkPromises);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(
      `Error bulk processing pricing terms for ${sku}, falling back to individual processing:`,
      message,
    );
    await processPricingTermsFallback(productId, sku, terms);
  }
}

async function processPricingTermsFallback(
  productId: number,
  sku: string,
  terms: AWSPricingFile['terms'],
): Promise<void> {
  if (!terms) return;

  const termPromises: Promise<void>[] = [];

  for (const [termType, termData] of Object.entries(terms)) {
    if (!termData || !termData[sku]) continue;

    for (const [, term] of Object.entries(termData[sku])) {
      termPromises.push(
        (async () => {
          try {
            // Upsert pricing term
            const termQuery = queries.upsertPricingTerm({
              productId,
              termType,
              offerTermCode: term.offerTermCode,
              sku: term.sku,
              effectiveDate: term.effectiveDate
                ? new Date(term.effectiveDate)
                : null,
            });
            const result = await queryOne<{ id: number }>(
              termQuery.text,
              termQuery.values,
            );

            if (!result) return;
            const pricingTermId = result.id;

            // Process price dimensions and term attributes concurrently
            const dimensionsPromise = term.priceDimensions
              ? (async () => {
                  // Delete existing dimensions first
                  const deleteQuery =
                    queries.deletePriceDimensions(pricingTermId);
                  await query(deleteQuery.text, deleteQuery.values);

                  // Create new dimensions individually
                  const dimensionEntries = Object.entries(term.priceDimensions);
                  if (dimensionEntries.length > 0) {
                    await Promise.all(
                      dimensionEntries.map(([rateCode, dimension]) => {
                        const pricePerUnit = Object.values(
                          dimension.pricePerUnit,
                        )[0];
                        const priceValue = parseFloat(pricePerUnit);

                        const dimQuery = queries.createPriceDimension({
                          pricingTermId,
                          rateCode,
                          description: dimension.description || null,
                          beginRange: dimension.beginRange || null,
                          endRange: dimension.endRange || null,
                          unit: dimension.unit,
                          pricePerUnitUsd: isNaN(priceValue)
                            ? null
                            : priceValue,
                          currency:
                            Object.keys(dimension.pricePerUnit)[0] || 'USD',
                          originalPricePerUnit: pricePerUnit,
                        });
                        return query(dimQuery.text, dimQuery.values);
                      }),
                    );
                  }
                })()
              : Promise.resolve();

            const attributesPromise = term.termAttributes
              ? Promise.all(
                  Object.entries(term.termAttributes).map(([name, value]) => {
                    const attrQuery = queries.upsertTermAttribute({
                      pricingTermId,
                      attributeName: name,
                      attributeValue: value,
                    });
                    return query(attrQuery.text, attrQuery.values);
                  }),
                )
              : Promise.resolve();

            await Promise.all([dimensionsPromise, attributesPromise]);
          } catch (error: unknown) {
            const message =
              error instanceof Error ? error.message : String(error);
            console.error(`Error processing pricing term for ${sku}:`, message);
          }
        })(),
      );
    }
  }

  await Promise.all(termPromises);
}

async function processRegion(
  regionCode: string,
): Promise<{ processed: number; total: number }> {
  console.log(`\nProcessing region: ${regionCode}`);

  const regionPath = join(AWS_FOLDER, regionCode);
  let processedCount = 0;
  let totalProducts = 0;

  try {
    const files = await readdir(regionPath);
    const jsonFiles = files
      .filter((file) => file.endsWith('.json'))
      .filter((file) => ALLOWED_SERVICES.includes(file.replace('.json', '')));

    if (jsonFiles.length === 0) {
      console.log(`   No JSON files found in ${regionCode}`);
      return { processed: 0, total: 0 };
    }

    // Process files in concurrent batches
    for (let i = 0; i < jsonFiles.length; i += MAX_CONCURRENT_FILES) {
      const fileChunk = jsonFiles.slice(i, i + MAX_CONCURRENT_FILES);

      const results = await Promise.all(
        fileChunk.map(async (file) => {
          const productCount = await processServiceFile(regionCode, file);
          if (productCount > 0) {
            console.log(
              `   ${file}: ${productCount} products in ${regionCode}`,
            );
          }
          return productCount;
        }),
      );

      processedCount += fileChunk.length;
      totalProducts += results.reduce((sum, count) => sum + count, 0);
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error reading region ${regionCode}: ${message}`);
  }

  return { processed: processedCount, total: totalProducts };
}

async function disableNonUniqueIndexes(): Promise<void> {
  console.log('Dropping non-unique indexes for faster seeding...');
  for (const indexName of queries.NON_UNIQUE_INDEXES) {
    const q = queries.dropIndex(indexName);
    await query(q.text, q.values);
  }
  console.log(`Dropped ${queries.NON_UNIQUE_INDEXES.length} indexes`);
}

async function enableNonUniqueIndexes(): Promise<void> {
  console.log('Recreating non-unique indexes...');
  for (const indexName of queries.NON_UNIQUE_INDEXES) {
    try {
      const q = queries.createIndex(indexName);
      await query(q.text, q.values);
      console.log(`   Created ${indexName}`);
    } catch (error) {
      console.error(`   Failed to create ${indexName}:`, error);
    }
  }
  console.log(`Recreated ${queries.NON_UNIQUE_INDEXES.length} indexes`);
}

async function main(): Promise<void> {
  console.log('Starting AWS pricing data seeding...');
  console.log(`Reading from: ${AWS_FOLDER}`);

  try {
    // Test database connection
    await connect();
    console.log('Database connected successfully');

    // Truncate all tables for fresh seed
    console.log('Truncating all tables...');
    const truncateQuery = queries.truncateAllTables();
    await query(truncateQuery.text, truncateQuery.values);
    console.log('Tables truncated');

    // Disable non-unique indexes for faster inserts
    await disableNonUniqueIndexes();

    // Get all regions
    const regions = await getRegions();
    console.log(`Found ${regions.length} regions`);

    if (regions.length === 0) {
      throw new Error('No region directories found in AWS folder');
    }

    // Seed regions
    await seedRegions(regions);

    // Process regions in concurrent chunks
    let totalFiles = 0;
    let totalProducts = 0;

    for (let i = 0; i < regions.length; i += REGION_CHUNK_SIZE) {
      const regionChunk = regions.slice(i, i + REGION_CHUNK_SIZE);

      const results = await Promise.all(
        regionChunk.map((region) => processRegion(region)),
      );

      results.forEach((result) => {
        totalFiles += result.processed;
        totalProducts += result.total;
      });
    }

    console.log('\n\nSeeding complete!');
    console.log(`Files processed: ${totalFiles}`);
    console.log(`Products processed: ${totalProducts.toLocaleString()}`);

    // Re-enable non-unique indexes
    await enableNonUniqueIndexes();

    // Get final stats
    const [productCount, serviceCount, attributeCount, pricingTermCount, priceDimensionCount, termAttributeCount] =
      await Promise.all([
        queryOne<{ count: number }>(queries.countTable('Product').text),
        queryOne<{ count: number }>(queries.countTable('Service').text),
        queryOne<{ count: number }>(
          queries.countTable('ProductAttribute').text,
        ),
        queryOne<{ count: number }>(queries.countTable('PricingTerm').text),
        queryOne<{ count: number }>(queries.countTable('PriceDimension').text),
        queryOne<{ count: number }>(queries.countTable('TermAttribute').text),
      ]);

    console.log('\nDatabase Statistics:');
    console.log(`   Products: ${(productCount?.count ?? 0).toLocaleString()}`);
    console.log(`   Services: ${(serviceCount?.count ?? 0).toLocaleString()}`);
    console.log(
      `   Attributes: ${(attributeCount?.count ?? 0).toLocaleString()}`,
    );
    console.log(
      `   Pricing Terms: ${(pricingTermCount?.count ?? 0).toLocaleString()}`,
    );
    console.log(
      `   Price Dimensions: ${(priceDimensionCount?.count ?? 0).toLocaleString()}`,
    );
    console.log(
      `   Term Attributes: ${(termAttributeCount?.count ?? 0).toLocaleString()}`,
    );
  } catch (error: unknown) {
    console.error('Fatal error:', error);
    // Try to re-enable indexes even on failure
    try {
      await enableNonUniqueIndexes();
    } catch {
      console.error('Failed to re-enable indexes after error');
    }
    process.exit(1);
  } finally {
    await disconnect();
  }
}

main().catch(console.error);
