-- AWS Pricing Database Schema

-- Create database if not exists
SELECT 'CREATE DATABASE aws_compute'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'aws_compute')\gexec

-- Connect to the database
\c aws_compute

-- Region table
CREATE TABLE "Region" (
    "regionCode" TEXT NOT NULL,
    "regionName" TEXT NOT NULL,

    CONSTRAINT "Region_pkey" PRIMARY KEY ("regionCode")
);

-- Service table
CREATE TABLE "Service" (
    "serviceCode" TEXT NOT NULL,
    "serviceName" TEXT NOT NULL,
    "formatVersion" TEXT,
    "disclaimer" TEXT,
    "version" TEXT,
    "publicationDate" TIMESTAMP(3),

    CONSTRAINT "Service_pkey" PRIMARY KEY ("serviceCode")
);

-- Product table
CREATE TABLE "Product" (
    "id" SERIAL NOT NULL,
    "sku" TEXT NOT NULL,
    "serviceCode" TEXT NOT NULL,
    "regionCode" TEXT NOT NULL,
    "productFamily" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- ProductAttribute table
CREATE TABLE "ProductAttribute" (
    "id" SERIAL NOT NULL,
    "productId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "value" TEXT,
    "dataType" TEXT NOT NULL DEFAULT 'string',

    CONSTRAINT "ProductAttribute_pkey" PRIMARY KEY ("id")
);

-- PricingTerm table
CREATE TABLE "PricingTerm" (
    "id" SERIAL NOT NULL,
    "productId" INTEGER NOT NULL,
    "termType" TEXT NOT NULL,
    "offerTermCode" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "effectiveDate" TIMESTAMP(3),

    CONSTRAINT "PricingTerm_pkey" PRIMARY KEY ("id")
);

-- PriceDimension table
CREATE TABLE "PriceDimension" (
    "id" SERIAL NOT NULL,
    "pricingTermId" INTEGER NOT NULL,
    "rateCode" TEXT NOT NULL,
    "description" TEXT,
    "beginRange" TEXT,
    "endRange" TEXT,
    "unit" TEXT,
    "pricePerUnitUsd" DOUBLE PRECISION,
    "currency" TEXT DEFAULT 'USD',
    "originalPricePerUnit" TEXT,

    CONSTRAINT "PriceDimension_pkey" PRIMARY KEY ("id")
);

-- TermAttribute table
CREATE TABLE "TermAttribute" (
    "id" SERIAL NOT NULL,
    "pricingTermId" INTEGER NOT NULL,
    "attributeName" TEXT NOT NULL,
    "attributeValue" TEXT,

    CONSTRAINT "TermAttribute_pkey" PRIMARY KEY ("id")
);

-- Unique Indexes
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");
CREATE UNIQUE INDEX "ProductAttribute_productId_name_value_key" ON "ProductAttribute"("productId", "name", "value");
CREATE UNIQUE INDEX "ProductAttribute_productId_name_key" ON "ProductAttribute"("productId", "name");
CREATE UNIQUE INDEX "PricingTerm_productId_termType_offerTermCode_key" ON "PricingTerm"("productId", "termType", "offerTermCode");
CREATE UNIQUE INDEX "TermAttribute_pricingTermId_attributeName_key" ON "TermAttribute"("pricingTermId", "attributeName");

-- Performance Indexes
CREATE INDEX "Product_serviceCode_regionCode_idx" ON "Product"("serviceCode", "regionCode");
CREATE INDEX "Product_serviceCode_regionCode_productFamily_idx" ON "Product"("serviceCode", "regionCode", "productFamily");
CREATE INDEX "Product_sku_idx" ON "Product"("sku");
CREATE INDEX "Product_productFamily_idx" ON "Product"("productFamily");
CREATE INDEX "Product_serviceCode_productFamily_idx" ON "Product"("serviceCode", "productFamily");
CREATE INDEX "Product_regionCode_productFamily_idx" ON "Product"("regionCode", "productFamily");

CREATE INDEX "ProductAttribute_name_value_idx" ON "ProductAttribute"("name", "value");
CREATE INDEX "ProductAttribute_name_dataType_idx" ON "ProductAttribute"("name", "dataType");
CREATE INDEX "ProductAttribute_productId_name_covering_idx" ON "ProductAttribute"("productId", "name") INCLUDE ("value");
CREATE INDEX "ProductAttribute_value_idx" ON "ProductAttribute"("value");

CREATE INDEX "PricingTerm_productId_idx" ON "PricingTerm"("productId");
CREATE INDEX "PricingTerm_termType_productId_idx" ON "PricingTerm"("termType", "productId");

CREATE INDEX "PriceDimension_unit_idx" ON "PriceDimension"("unit");
CREATE INDEX "PriceDimension_pricePerUnitUsd_idx" ON "PriceDimension"("pricePerUnitUsd");
CREATE INDEX "PriceDimension_pricePerUnitUsd_unit_idx" ON "PriceDimension"("pricePerUnitUsd", "unit");
CREATE INDEX "PriceDimension_pricingTermId_unit_idx" ON "PriceDimension"("pricingTermId", "unit");
CREATE INDEX "PriceDimension_pricingTermId_hrs_partial_idx" ON "PriceDimension"("pricingTermId") WHERE "unit" IN ('Hrs', 'Hours');
CREATE INDEX "PriceDimension_pricingTermId_quantity_partial_idx" ON "PriceDimension"("pricingTermId") WHERE "unit" = 'Quantity';

-- Foreign Keys
ALTER TABLE "Product" ADD CONSTRAINT "Product_serviceCode_fkey" FOREIGN KEY ("serviceCode") REFERENCES "Service"("serviceCode") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Product" ADD CONSTRAINT "Product_regionCode_fkey" FOREIGN KEY ("regionCode") REFERENCES "Region"("regionCode") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductAttribute" ADD CONSTRAINT "ProductAttribute_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PricingTerm" ADD CONSTRAINT "PricingTerm_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PriceDimension" ADD CONSTRAINT "PriceDimension_pricingTermId_fkey" FOREIGN KEY ("pricingTermId") REFERENCES "PricingTerm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TermAttribute" ADD CONSTRAINT "TermAttribute_pricingTermId_fkey" FOREIGN KEY ("pricingTermId") REFERENCES "PricingTerm"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ============================================================================
-- VIEWS - Agent-Friendly Semantic Layer for AWS Pricing Queries
-- ============================================================================
-- Design: Service-specific, fully-flattened views optimized for Text-to-SQL agents
-- Each view is self-contained with all relevant attributes as columns
-- Monthly costs pre-calculated (hourly × 730 hours)
-- ============================================================================

-- ============================================================================
-- UTILITY VIEWS
-- ============================================================================

-- v_service_catalog: Discovery view - what services, regions, and product families exist
CREATE VIEW v_service_catalog AS
SELECT
    s."serviceCode",
    s."serviceName",
    r."regionCode",
    r."regionName",
    p."productFamily",
    COUNT(DISTINCT p.id) AS "productCount",
    ARRAY_AGG(DISTINCT pt."termType") FILTER (WHERE pt."termType" IS NOT NULL) AS "availableTermTypes"
FROM "Service" s
LEFT JOIN "Product" p ON s."serviceCode" = p."serviceCode"
LEFT JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "PricingTerm" pt ON p.id = pt."productId"
GROUP BY s."serviceCode", s."serviceName", r."regionCode", r."regionName", p."productFamily";

-- ============================================================================
-- EC2 - Elastic Compute Cloud
-- ============================================================================

-- v_ec2_instances: EC2 instance specifications and pricing (fully flattened)
CREATE VIEW v_ec2_instances AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Instance Specifications
    MAX(CASE WHEN pa.name = 'instanceType' THEN pa.value END) AS "instanceType",
    MAX(CASE WHEN pa.name = 'instanceFamily' THEN pa.value END) AS "instanceFamily",
    MAX(CASE WHEN pa.name = 'vcpu' THEN pa.value END) AS "vcpu",
    MAX(CASE WHEN pa.name = 'memory' THEN pa.value END) AS "memory",
    MAX(CASE WHEN pa.name = 'storage' THEN pa.value END) AS "storage",
    MAX(CASE WHEN pa.name = 'networkPerformance' THEN pa.value END) AS "networkPerformance",
    MAX(CASE WHEN pa.name = 'processorArchitecture' THEN pa.value END) AS "processorArchitecture",
    MAX(CASE WHEN pa.name = 'physicalProcessor' THEN pa.value END) AS "physicalProcessor",
    MAX(CASE WHEN pa.name = 'clockSpeed' THEN pa.value END) AS "clockSpeed",
    MAX(CASE WHEN pa.name = 'currentGeneration' THEN pa.value END) AS "currentGeneration",
    MAX(CASE WHEN pa.name = 'dedicatedEbsThroughput' THEN pa.value END) AS "dedicatedEbsThroughput",
    MAX(CASE WHEN pa.name = 'enhancedNetworkingSupported' THEN pa.value END) AS "enhancedNetworkingSupported",
    MAX(CASE WHEN pa.name = 'gpu' THEN pa.value END) AS "gpu",
    MAX(CASE WHEN pa.name = 'gpuMemory' THEN pa.value END) AS "gpuMemory",

    -- Operating System & License
    MAX(CASE WHEN pa.name = 'operatingSystem' THEN pa.value END) AS "operatingSystem",
    MAX(CASE WHEN pa.name = 'licenseModel' THEN pa.value END) AS "licenseModel",
    MAX(CASE WHEN pa.name = 'preInstalledSw' THEN pa.value END) AS "preInstalledSw",
    MAX(CASE WHEN pa.name = 'tenancy' THEN pa.value END) AS "tenancy",
    MAX(CASE WHEN pa.name = 'capacitystatus' THEN pa.value END) AS "capacityStatus",
    MAX(CASE WHEN pa.name = 'marketoption' THEN pa.value END) AS "marketOption",

    -- Pricing (OnDemand)
    pt."termType",
    pd."pricePerUnitUsd" AS "hourlyPriceUsd",
    pd."pricePerUnitUsd" * 730 AS "monthlyPriceUsd",
    pd."pricePerUnitUsd" * 730 * 12 AS "yearlyPriceUsd",
    pd.unit AS "billingUnit",

    -- Reserved Instance Terms (NULL for OnDemand)
    MAX(CASE WHEN ta."attributeName" = 'LeaseContractLength' THEN ta."attributeValue" END) AS "leaseContractLength",
    MAX(CASE WHEN ta."attributeName" = 'OfferingClass' THEN ta."attributeValue" END) AS "offeringClass",
    MAX(CASE WHEN ta."attributeName" = 'PurchaseOption' THEN ta."attributeValue" END) AS "purchaseOption",
    MAX(CASE WHEN pd2.unit = 'Quantity' THEN pd2."pricePerUnitUsd" END) AS "upfrontFeeUsd"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id AND pd.unit IN ('Hrs', 'Hours')
LEFT JOIN "PriceDimension" pd2 ON pd2."pricingTermId" = pt.id AND pd2.unit = 'Quantity'
LEFT JOIN "TermAttribute" ta ON ta."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonEC2'
  AND p."productFamily" IN ('Compute Instance', 'Compute Instance (bare metal)')
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- LAMBDA - Serverless Functions
-- ============================================================================

-- v_lambda: Lambda pricing for requests, duration, storage, provisioned concurrency
CREATE VIEW v_lambda AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Lambda Attributes
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "pricingGroup",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd.unit AS "billingUnit",
    pd.description AS "priceDescription",

    -- Pre-calculated estimates (for 1M requests or 1M GB-seconds)
    CASE
        WHEN pd.unit = 'Requests' THEN pd."pricePerUnitUsd" * 1000000
        WHEN pd.unit = 'Lambda-GB-Second' THEN pd."pricePerUnitUsd" * 1000000
        WHEN pd.unit = 'Second' THEN pd."pricePerUnitUsd" * 1000000
        ELSE pd."pricePerUnitUsd"
    END AS "costPerMillionUnits"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AWSLambda'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit, pd.description;

-- ============================================================================
-- RDS - Relational Database Service
-- ============================================================================

-- v_rds_instances: RDS database instance pricing
CREATE VIEW v_rds_instances AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Database Configuration
    MAX(CASE WHEN pa.name = 'instanceType' THEN pa.value END) AS "instanceType",
    MAX(CASE WHEN pa.name = 'instanceTypeFamily' THEN pa.value END) AS "instanceTypeFamily",
    MAX(CASE WHEN pa.name = 'databaseEngine' THEN pa.value END) AS "databaseEngine",
    MAX(CASE WHEN pa.name = 'databaseEdition' THEN pa.value END) AS "databaseEdition",
    MAX(CASE WHEN pa.name = 'engineCode' THEN pa.value END) AS "engineCode",
    MAX(CASE WHEN pa.name = 'deploymentOption' THEN pa.value END) AS "deploymentOption",
    MAX(CASE WHEN pa.name = 'licenseModel' THEN pa.value END) AS "licenseModel",

    -- Instance Specifications
    MAX(CASE WHEN pa.name = 'vcpu' THEN pa.value END) AS "vcpu",
    MAX(CASE WHEN pa.name = 'memory' THEN pa.value END) AS "memory",
    MAX(CASE WHEN pa.name = 'networkPerformance' THEN pa.value END) AS "networkPerformance",
    MAX(CASE WHEN pa.name = 'processorArchitecture' THEN pa.value END) AS "processorArchitecture",
    MAX(CASE WHEN pa.name = 'currentGeneration' THEN pa.value END) AS "currentGeneration",
    MAX(CASE WHEN pa.name = 'storage' THEN pa.value END) AS "storage",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd" AS "hourlyPriceUsd",
    pd."pricePerUnitUsd" * 730 AS "monthlyPriceUsd",
    pd."pricePerUnitUsd" * 730 * 12 AS "yearlyPriceUsd",
    pd.unit AS "billingUnit",

    -- Reserved Terms
    MAX(CASE WHEN ta."attributeName" = 'LeaseContractLength' THEN ta."attributeValue" END) AS "leaseContractLength",
    MAX(CASE WHEN ta."attributeName" = 'OfferingClass' THEN ta."attributeValue" END) AS "offeringClass",
    MAX(CASE WHEN ta."attributeName" = 'PurchaseOption' THEN ta."attributeValue" END) AS "purchaseOption",
    MAX(CASE WHEN pd2.unit = 'Quantity' THEN pd2."pricePerUnitUsd" END) AS "upfrontFeeUsd"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id AND pd.unit IN ('Hrs', 'Hours')
LEFT JOIN "PriceDimension" pd2 ON pd2."pricingTermId" = pt.id AND pd2.unit = 'Quantity'
LEFT JOIN "TermAttribute" ta ON ta."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonRDS'
  AND p."productFamily" = 'Database Instance'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- v_rds_storage: RDS storage pricing (separate from instances)
CREATE VIEW v_rds_storage AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Storage Configuration
    MAX(CASE WHEN pa.name = 'volumeType' THEN pa.value END) AS "volumeType",
    MAX(CASE WHEN pa.name = 'deploymentOption' THEN pa.value END) AS "deploymentOption",
    MAX(CASE WHEN pa.name = 'databaseEngine' THEN pa.value END) AS "databaseEngine",
    MAX(CASE WHEN pa.name = 'storageMedia' THEN pa.value END) AS "storageMedia",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd" AS "pricePerGbMonth",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonRDS'
  AND p."productFamily" IN ('Database Storage', 'Provisioned IOPS', 'Storage Snapshot')
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- DYNAMODB - NoSQL Database
-- ============================================================================

-- v_dynamodb: DynamoDB pricing for capacity and storage
CREATE VIEW v_dynamodb AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- DynamoDB Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "pricingGroup",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",
    MAX(CASE WHEN pa.name = 'volumeType' THEN pa.value END) AS "volumeType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd.unit AS "billingUnit",
    pd.description AS "priceDescription"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonDynamoDB'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit, pd.description;

-- ============================================================================
-- ELASTICACHE - In-Memory Cache
-- ============================================================================

-- v_elasticache: ElastiCache Redis/Memcached pricing
CREATE VIEW v_elasticache AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Cache Configuration
    MAX(CASE WHEN pa.name = 'instanceType' THEN pa.value END) AS "instanceType",
    MAX(CASE WHEN pa.name = 'instanceFamily' THEN pa.value END) AS "instanceFamily",
    MAX(CASE WHEN pa.name = 'cacheEngine' THEN pa.value END) AS "cacheEngine",
    MAX(CASE WHEN pa.name = 'vcpu' THEN pa.value END) AS "vcpu",
    MAX(CASE WHEN pa.name = 'memory' THEN pa.value END) AS "memory",
    MAX(CASE WHEN pa.name = 'networkPerformance' THEN pa.value END) AS "networkPerformance",
    MAX(CASE WHEN pa.name = 'currentGeneration' THEN pa.value END) AS "currentGeneration",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd" AS "hourlyPriceUsd",
    pd."pricePerUnitUsd" * 730 AS "monthlyPriceUsd",
    pd."pricePerUnitUsd" * 730 * 12 AS "yearlyPriceUsd",
    pd.unit AS "billingUnit",

    -- Reserved Terms
    MAX(CASE WHEN ta."attributeName" = 'LeaseContractLength' THEN ta."attributeValue" END) AS "leaseContractLength",
    MAX(CASE WHEN ta."attributeName" = 'OfferingClass' THEN ta."attributeValue" END) AS "offeringClass",
    MAX(CASE WHEN ta."attributeName" = 'PurchaseOption' THEN ta."attributeValue" END) AS "purchaseOption",
    MAX(CASE WHEN pd2.unit = 'Quantity' THEN pd2."pricePerUnitUsd" END) AS "upfrontFeeUsd"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id AND pd.unit IN ('Hrs', 'Hours')
LEFT JOIN "PriceDimension" pd2 ON pd2."pricingTermId" = pt.id AND pd2.unit = 'Quantity'
LEFT JOIN "TermAttribute" ta ON ta."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonElastiCache'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- S3 - Simple Storage Service
-- ============================================================================

-- v_s3_storage: S3 storage pricing by storage class
CREATE VIEW v_s3_storage AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Storage Configuration
    MAX(CASE WHEN pa.name = 'storageClass' THEN pa.value END) AS "storageClass",
    MAX(CASE WHEN pa.name = 'volumeType' THEN pa.value END) AS "volumeType",
    MAX(CASE WHEN pa.name = 'availability' THEN pa.value END) AS "availability",
    MAX(CASE WHEN pa.name = 'durability' THEN pa.value END) AS "durability",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd" AS "pricePerGbMonth",
    pd."pricePerUnitUsd" * 1024 AS "pricePerTbMonth",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonS3'
  AND p."productFamily" = 'Storage'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- v_s3_requests: S3 API request pricing
CREATE VIEW v_s3_requests AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Request Configuration
    MAX(CASE WHEN pa.name = 'storageClass' THEN pa.value END) AS "storageClass",
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "requestGroup",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd."pricePerUnitUsd" * 1000 AS "pricePer1000Requests",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonS3'
  AND p."productFamily" = 'API Request'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- v_s3_transfer: S3 data transfer pricing
CREATE VIEW v_s3_transfer AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Transfer Configuration
    MAX(CASE WHEN pa.name = 'transferType' THEN pa.value END) AS "transferType",
    MAX(CASE WHEN pa.name = 'fromLocation' THEN pa.value END) AS "fromLocation",
    MAX(CASE WHEN pa.name = 'toLocation' THEN pa.value END) AS "toLocation",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing (tiered)
    pt."termType",
    pd."pricePerUnitUsd" AS "pricePerGb",
    pd."pricePerUnitUsd" * 1024 AS "pricePerTb",
    pd."beginRange",
    pd."endRange",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" IN ('AmazonS3', 'AWSDataTransfer')
  AND p."productFamily" = 'Data Transfer'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd."beginRange", pd."endRange", pd.unit;

-- ============================================================================
-- CLOUDFRONT - Content Delivery Network
-- ============================================================================

-- v_cloudfront: CloudFront CDN pricing
CREATE VIEW v_cloudfront AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- CDN Configuration
    MAX(CASE WHEN pa.name = 'location' THEN pa.value END) AS "edgeLocation",
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "pricingGroup",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",
    MAX(CASE WHEN pa.name = 'transferType' THEN pa.value END) AS "transferType",

    -- Pricing (tiered)
    pt."termType",
    pd."pricePerUnitUsd",
    pd."beginRange",
    pd."endRange",
    pd.unit AS "billingUnit",
    pd.description AS "priceDescription"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonCloudFront'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd."beginRange", pd."endRange", pd.unit, pd.description;

-- ============================================================================
-- ELB - Elastic Load Balancing (ALB, NLB, Gateway LB)
-- ============================================================================

-- v_load_balancers: Load Balancer pricing
CREATE VIEW v_load_balancers AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Load Balancer Type
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "loadBalancerType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",
    MAX(CASE WHEN pa.name = 'operation' THEN pa.value END) AS "operation",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd" AS "hourlyPriceUsd",
    pd."pricePerUnitUsd" * 730 AS "monthlyPriceUsd",
    pd."pricePerUnitUsd" * 730 * 12 AS "yearlyPriceUsd",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AWSELB'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- API GATEWAY
-- ============================================================================

-- v_api_gateway: API Gateway pricing (REST, HTTP, WebSocket)
CREATE VIEW v_api_gateway AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- API Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "apiType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd."pricePerUnitUsd" * 1000000 AS "pricePerMillionRequests",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonApiGateway'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- SQS & SNS - Messaging
-- ============================================================================

-- v_sqs: Simple Queue Service pricing
CREATE VIEW v_sqs AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Queue Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "queueType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd."pricePerUnitUsd" * 1000000 AS "pricePerMillionRequests",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AWSQueueService'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- v_sns: Simple Notification Service pricing
CREATE VIEW v_sns AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Notification Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "notificationType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd."pricePerUnitUsd" * 1000000 AS "pricePerMillionNotifications",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonSNS'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- SES - Simple Email Service
-- ============================================================================

-- v_ses: Simple Email Service pricing
CREATE VIEW v_ses AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Email Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "emailType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd."pricePerUnitUsd" * 1000 AS "pricePer1000Emails",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonSES'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- COGNITO - Authentication
-- ============================================================================

-- v_cognito: Cognito User Pool pricing
CREATE VIEW v_cognito AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Cognito Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "authType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd.unit AS "billingUnit",
    pd.description AS "priceDescription"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonCognito'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit, pd.description;

-- ============================================================================
-- ECS & FARGATE - Container Services
-- ============================================================================

-- v_ecs_fargate: ECS and Fargate pricing
CREATE VIEW v_ecs_fargate AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- Container Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "resourceType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",
    MAX(CASE WHEN pa.name = 'cputype' THEN pa.value END) AS "cpuType",
    MAX(CASE WHEN pa.name = 'operatingSystem' THEN pa.value END) AS "operatingSystem",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd" AS "hourlyPriceUsd",
    pd."pricePerUnitUsd" * 730 AS "monthlyPriceUsd",
    pd."pricePerUnitUsd" * 730 * 12 AS "yearlyPriceUsd",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" IN ('AmazonECS', 'AmazonEKS')
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

-- ============================================================================
-- ROUTE53 - DNS
-- ============================================================================

-- v_route53: Route 53 DNS pricing
CREATE VIEW v_route53 AS
SELECT
    p.id AS "productId",
    p.sku,
    p."regionCode",
    r."regionName",
    p."productFamily",

    -- DNS Configuration
    MAX(CASE WHEN pa.name = 'group' THEN pa.value END) AS "queryType",
    MAX(CASE WHEN pa.name = 'groupDescription' THEN pa.value END) AS "groupDescription",
    MAX(CASE WHEN pa.name = 'usagetype' THEN pa.value END) AS "usageType",

    -- Pricing
    pt."termType",
    pd."pricePerUnitUsd",
    pd."pricePerUnitUsd" * 1000000 AS "pricePerMillionQueries",
    pd.unit AS "billingUnit"

FROM "Product" p
JOIN "Region" r ON p."regionCode" = r."regionCode"
LEFT JOIN "ProductAttribute" pa ON pa."productId" = p.id
JOIN "PricingTerm" pt ON pt."productId" = p.id
JOIN "PriceDimension" pd ON pd."pricingTermId" = pt.id
WHERE p."serviceCode" = 'AmazonRoute53'
GROUP BY p.id, p.sku, p."regionCode", r."regionName", p."productFamily",
         pt."termType", pd."pricePerUnitUsd", pd.unit;

