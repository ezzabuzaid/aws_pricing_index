import type {
  ProductRecord,
  AttributeRecord,
  PricingTermRecord,
  PriceDimensionRecord,
  TermAttributeRecord,
} from './types.ts';

export interface QueryConfig {
  text: string;
  values: unknown[];
}

// Region queries
export function upsertRegion(
  regionCode: string,
  regionName: string
): QueryConfig {
  return {
    text: `
      INSERT INTO "Region" ("regionCode", "regionName")
      VALUES ($1, $2)
      ON CONFLICT ("regionCode") DO UPDATE SET "regionName" = EXCLUDED."regionName"
    `,
    values: [regionCode, regionName],
  };
}

// Service queries
export function upsertService(
  serviceCode: string,
  serviceName: string,
  formatVersion: string | null,
  disclaimer: string | null,
  version: string | null,
  publicationDate: Date | null
): QueryConfig {
  return {
    text: `
      INSERT INTO "Service" ("serviceCode", "serviceName", "formatVersion", "disclaimer", "version", "publicationDate")
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT ("serviceCode") DO UPDATE SET
        "serviceName" = EXCLUDED."serviceName",
        "formatVersion" = EXCLUDED."formatVersion",
        "disclaimer" = EXCLUDED."disclaimer",
        "version" = EXCLUDED."version",
        "publicationDate" = EXCLUDED."publicationDate"
    `,
    values: [
      serviceCode,
      serviceName,
      formatVersion,
      disclaimer,
      version,
      publicationDate,
    ],
  };
}

// Product queries
export function bulkInsertProducts(products: ProductRecord[]): QueryConfig {
  const skus: string[] = [];
  const serviceCodes: string[] = [];
  const regionCodes: string[] = [];
  const productFamilies: (string | null)[] = [];
  const updatedAts: Date[] = [];

  for (const p of products) {
    skus.push(p.sku);
    serviceCodes.push(p.serviceCode);
    regionCodes.push(p.regionCode);
    productFamilies.push(p.productFamily);
    updatedAts.push(new Date());
  }

  return {
    text: `
      INSERT INTO "Product" ("sku", "serviceCode", "regionCode", "productFamily", "updatedAt")
      SELECT * FROM UNNEST($1::text[], $2::text[], $3::text[], $4::text[], $5::timestamp[])
      ON CONFLICT ("sku") DO NOTHING
    `,
    values: [skus, serviceCodes, regionCodes, productFamilies, updatedAts],
  };
}

export function findProductsBySkus(
  skus: string[],
  serviceCode: string,
  regionCode: string
): QueryConfig {
  return {
    text: `
      SELECT "id", "sku" FROM "Product"
      WHERE "sku" = ANY($1::text[])
        AND "serviceCode" = $2
        AND "regionCode" = $3
    `,
    values: [skus, serviceCode, regionCode],
  };
}

export function upsertProduct(product: ProductRecord): QueryConfig {
  return {
    text: `
      INSERT INTO "Product" ("sku", "serviceCode", "regionCode", "productFamily", "updatedAt")
      VALUES ($1, $2, $3, $4, NOW())
      ON CONFLICT ("sku") DO UPDATE SET
        "serviceCode" = EXCLUDED."serviceCode",
        "regionCode" = EXCLUDED."regionCode",
        "productFamily" = EXCLUDED."productFamily",
        "updatedAt" = NOW()
      RETURNING "id"
    `,
    values: [
      product.sku,
      product.serviceCode,
      product.regionCode,
      product.productFamily,
    ],
  };
}

// Product Attribute queries
export function bulkInsertAttributes(
  attributes: AttributeRecord[]
): QueryConfig {
  const productIds: number[] = [];
  const names: string[] = [];
  const values: (string | null)[] = [];
  const dataTypes: string[] = [];

  for (const a of attributes) {
    productIds.push(a.productId);
    names.push(a.name);
    values.push(a.value);
    dataTypes.push(a.dataType);
  }

  return {
    text: `
      INSERT INTO "ProductAttribute" ("productId", "name", "value", "dataType")
      SELECT * FROM UNNEST($1::int[], $2::text[], $3::text[], $4::text[])
      ON CONFLICT ("productId", "name") DO NOTHING
    `,
    values: [productIds, names, values, dataTypes],
  };
}

export function upsertAttribute(attr: AttributeRecord): QueryConfig {
  return {
    text: `
      INSERT INTO "ProductAttribute" ("productId", "name", "value", "dataType")
      VALUES ($1, $2, $3, $4)
      ON CONFLICT ("productId", "name") DO UPDATE SET
        "value" = EXCLUDED."value",
        "dataType" = EXCLUDED."dataType"
    `,
    values: [attr.productId, attr.name, attr.value, attr.dataType],
  };
}

// Pricing Term queries
export function bulkInsertPricingTerms(
  terms: PricingTermRecord[]
): QueryConfig {
  const productIds: number[] = [];
  const termTypes: string[] = [];
  const offerTermCodes: string[] = [];
  const skus: string[] = [];
  const effectiveDates: (Date | null)[] = [];

  for (const t of terms) {
    productIds.push(t.productId);
    termTypes.push(t.termType);
    offerTermCodes.push(t.offerTermCode);
    skus.push(t.sku);
    effectiveDates.push(t.effectiveDate);
  }

  return {
    text: `
      INSERT INTO "PricingTerm" ("productId", "termType", "offerTermCode", "sku", "effectiveDate")
      SELECT * FROM UNNEST($1::int[], $2::text[], $3::text[], $4::text[], $5::timestamp[])
      ON CONFLICT ("productId", "termType", "offerTermCode") DO NOTHING
    `,
    values: [productIds, termTypes, offerTermCodes, skus, effectiveDates],
  };
}

export function findPricingTerms(
  productId: number,
  terms: { termType: string; offerTermCode: string }[]
): QueryConfig {
  const termTypes = terms.map((t) => t.termType);
  const offerTermCodes = terms.map((t) => t.offerTermCode);

  return {
    text: `
      SELECT "id", "termType", "offerTermCode" FROM "PricingTerm"
      WHERE "productId" = $1
        AND ("termType", "offerTermCode") IN (
          SELECT * FROM UNNEST($2::text[], $3::text[])
        )
    `,
    values: [productId, termTypes, offerTermCodes],
  };
}

export function upsertPricingTerm(term: PricingTermRecord): QueryConfig {
  return {
    text: `
      INSERT INTO "PricingTerm" ("productId", "termType", "offerTermCode", "sku", "effectiveDate")
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT ("productId", "termType", "offerTermCode") DO UPDATE SET
        "sku" = EXCLUDED."sku",
        "effectiveDate" = EXCLUDED."effectiveDate"
      RETURNING "id"
    `,
    values: [
      term.productId,
      term.termType,
      term.offerTermCode,
      term.sku,
      term.effectiveDate,
    ],
  };
}

// Price Dimension queries
export function bulkInsertPriceDimensions(
  dimensions: PriceDimensionRecord[]
): QueryConfig {
  const pricingTermIds: number[] = [];
  const rateCodes: string[] = [];
  const descriptions: (string | null)[] = [];
  const beginRanges: (string | null)[] = [];
  const endRanges: (string | null)[] = [];
  const units: string[] = [];
  const pricesUsd: (number | null)[] = [];
  const currencies: string[] = [];
  const originalPrices: string[] = [];

  for (const d of dimensions) {
    pricingTermIds.push(d.pricingTermId);
    rateCodes.push(d.rateCode);
    descriptions.push(d.description);
    beginRanges.push(d.beginRange);
    endRanges.push(d.endRange);
    units.push(d.unit);
    pricesUsd.push(d.pricePerUnitUsd);
    currencies.push(d.currency);
    originalPrices.push(d.originalPricePerUnit);
  }

  return {
    text: `
      INSERT INTO "PriceDimension" (
        "pricingTermId", "rateCode", "description", "beginRange", "endRange",
        "unit", "pricePerUnitUsd", "currency", "originalPricePerUnit"
      )
      SELECT * FROM UNNEST(
        $1::int[], $2::text[], $3::text[], $4::text[], $5::text[],
        $6::text[], $7::double precision[], $8::text[], $9::text[]
      )
    `,
    values: [
      pricingTermIds,
      rateCodes,
      descriptions,
      beginRanges,
      endRanges,
      units,
      pricesUsd,
      currencies,
      originalPrices,
    ],
  };
}

export function deletePriceDimensions(pricingTermId: number): QueryConfig {
  return {
    text: `DELETE FROM "PriceDimension" WHERE "pricingTermId" = $1`,
    values: [pricingTermId],
  };
}

export function createPriceDimension(dim: PriceDimensionRecord): QueryConfig {
  return {
    text: `
      INSERT INTO "PriceDimension" (
        "pricingTermId", "rateCode", "description", "beginRange", "endRange",
        "unit", "pricePerUnitUsd", "currency", "originalPricePerUnit"
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `,
    values: [
      dim.pricingTermId,
      dim.rateCode,
      dim.description,
      dim.beginRange,
      dim.endRange,
      dim.unit,
      dim.pricePerUnitUsd,
      dim.currency,
      dim.originalPricePerUnit,
    ],
  };
}

// Term Attribute queries
export function bulkInsertTermAttributes(
  attributes: TermAttributeRecord[]
): QueryConfig {
  const pricingTermIds: number[] = [];
  const attributeNames: string[] = [];
  const attributeValues: string[] = [];

  for (const a of attributes) {
    pricingTermIds.push(a.pricingTermId);
    attributeNames.push(a.attributeName);
    attributeValues.push(a.attributeValue);
  }

  return {
    text: `
      INSERT INTO "TermAttribute" ("pricingTermId", "attributeName", "attributeValue")
      SELECT * FROM UNNEST($1::int[], $2::text[], $3::text[])
      ON CONFLICT ("pricingTermId", "attributeName") DO NOTHING
    `,
    values: [pricingTermIds, attributeNames, attributeValues],
  };
}

export function upsertTermAttribute(attr: TermAttributeRecord): QueryConfig {
  return {
    text: `
      INSERT INTO "TermAttribute" ("pricingTermId", "attributeName", "attributeValue")
      VALUES ($1, $2, $3)
      ON CONFLICT ("pricingTermId", "attributeName") DO UPDATE SET
        "attributeValue" = EXCLUDED."attributeValue"
    `,
    values: [attr.pricingTermId, attr.attributeName, attr.attributeValue],
  };
}

// Statistics queries
export function countTable(tableName: string): QueryConfig {
  return {
    text: `SELECT COUNT(*)::int as count FROM "${tableName}"`,
    values: [],
  };
}

// Non-unique indexes to disable during seeding for performance.
// Must mirror the non-unique CREATE INDEX statements in ddl.sql exactly.
export const NON_UNIQUE_INDEXES = [
  // Product indexes
  'Product_serviceCode_regionCode_idx',
  'Product_serviceCode_regionCode_productFamily_idx',
  'Product_productFamily_idx',
  'Product_serviceCode_productFamily_idx',
  'Product_regionCode_productFamily_idx',
  // ProductAttribute indexes
  'ProductAttribute_name_value_idx',
  'ProductAttribute_name_dataType_idx',
  'ProductAttribute_productId_name_covering_idx',
  'ProductAttribute_value_idx',
  // PricingTerm indexes
  'PricingTerm_productId_idx',
  'PricingTerm_termType_productId_idx',
  // PriceDimension indexes
  'PriceDimension_unit_idx',
  'PriceDimension_pricePerUnitUsd_idx',
  'PriceDimension_pricePerUnitUsd_unit_idx',
  'PriceDimension_pricingTermId_unit_idx',
  'PriceDimension_pricingTermId_hrs_partial_idx',
  'PriceDimension_pricingTermId_quantity_partial_idx',
];

// Index definitions for recreation. Keys must match NON_UNIQUE_INDEXES and the
// statements must match ddl.sql so a seed run rebuilds the exact same indexes.
export const INDEX_DEFINITIONS: Record<string, string> = {
  'Product_serviceCode_regionCode_idx': 'CREATE INDEX "Product_serviceCode_regionCode_idx" ON "Product"("serviceCode", "regionCode")',
  'Product_serviceCode_regionCode_productFamily_idx': 'CREATE INDEX "Product_serviceCode_regionCode_productFamily_idx" ON "Product"("serviceCode", "regionCode", "productFamily")',
  'Product_productFamily_idx': 'CREATE INDEX "Product_productFamily_idx" ON "Product"("productFamily")',
  'Product_serviceCode_productFamily_idx': 'CREATE INDEX "Product_serviceCode_productFamily_idx" ON "Product"("serviceCode", "productFamily")',
  'Product_regionCode_productFamily_idx': 'CREATE INDEX "Product_regionCode_productFamily_idx" ON "Product"("regionCode", "productFamily")',
  'ProductAttribute_name_value_idx': 'CREATE INDEX "ProductAttribute_name_value_idx" ON "ProductAttribute"("name", "value")',
  'ProductAttribute_name_dataType_idx': 'CREATE INDEX "ProductAttribute_name_dataType_idx" ON "ProductAttribute"("name", "dataType")',
  'ProductAttribute_productId_name_covering_idx': 'CREATE INDEX "ProductAttribute_productId_name_covering_idx" ON "ProductAttribute"("productId", "name") INCLUDE ("value")',
  'ProductAttribute_value_idx': 'CREATE INDEX "ProductAttribute_value_idx" ON "ProductAttribute"("value")',
  'PricingTerm_productId_idx': 'CREATE INDEX "PricingTerm_productId_idx" ON "PricingTerm"("productId")',
  'PricingTerm_termType_productId_idx': 'CREATE INDEX "PricingTerm_termType_productId_idx" ON "PricingTerm"("termType", "productId")',
  'PriceDimension_unit_idx': 'CREATE INDEX "PriceDimension_unit_idx" ON "PriceDimension"("unit")',
  'PriceDimension_pricePerUnitUsd_idx': 'CREATE INDEX "PriceDimension_pricePerUnitUsd_idx" ON "PriceDimension"("pricePerUnitUsd")',
  'PriceDimension_pricePerUnitUsd_unit_idx': 'CREATE INDEX "PriceDimension_pricePerUnitUsd_unit_idx" ON "PriceDimension"("pricePerUnitUsd", "unit")',
  'PriceDimension_pricingTermId_unit_idx': 'CREATE INDEX "PriceDimension_pricingTermId_unit_idx" ON "PriceDimension"("pricingTermId", "unit")',
  'PriceDimension_pricingTermId_hrs_partial_idx': `CREATE INDEX "PriceDimension_pricingTermId_hrs_partial_idx" ON "PriceDimension"("pricingTermId") WHERE "unit" IN ('Hrs', 'Hours')`,
  'PriceDimension_pricingTermId_quantity_partial_idx': `CREATE INDEX "PriceDimension_pricingTermId_quantity_partial_idx" ON "PriceDimension"("pricingTermId") WHERE "unit" = 'Quantity'`,
};

export function dropIndex(indexName: string): QueryConfig {
  return {
    text: `DROP INDEX IF EXISTS "${indexName}"`,
    values: [],
  };
}

export function createIndex(indexName: string): QueryConfig {
  const definition = INDEX_DEFINITIONS[indexName];
  if (!definition) {
    throw new Error(`Unknown index: ${indexName}`);
  }
  return {
    text: definition,
    values: [],
  };
}

export function truncateAllTables(): QueryConfig {
  return {
    text: `
      TRUNCATE TABLE "TermAttribute", "PriceDimension", "PricingTerm", "ProductAttribute", "Product", "Service", "Region" CASCADE
    `,
    values: [],
  };
}
