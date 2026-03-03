# AWS Pricing Dataset + Postgres Semantic Layer for AI-Friendly Cloud Cost Analysis

AWS pricing dataset + Postgres semantic layer for AI-friendly cloud cost analysis.

This repository:

- Downloads AWS public pricing JSON data by service and region into `aws/`
- Seeds normalized pricing data into Postgres
- Exposes agent-friendly SQL views (flattened, service-specific) for natural-language and Text-to-SQL workflows

## Repository layout

- `aws/` - raw AWS pricing snapshots (one folder per region, one JSON file per service)
- `compute/fetch-aws-pricing.ts` - pulls AWS pricing catalogs into `aws/`
- `compute/ddl.sql` - database schema + indexes + analytical views
- `compute/seed.ts` - ingests raw JSON into Postgres tables
- `compute/cleanup-regions.ts` - optional cleanup to keep only major regions
- `use-cases.md` - sample AI/FinOps questions this dataset supports

## Prerequisites

- Node.js LTS
- PostgreSQL 17+

Install dependencies:

```bash
npm install
```

## Quick start

### 1) Fetch raw AWS pricing data

```bash
node compute/fetch-aws-pricing.ts
```

This updates:

- `aws/index.json`
- `aws/<region>/<service>.json`

### 2) Initialize the database

Apply schema and views:

```bash
DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/aws_compute" \
psql "$DATABASE_URL" -f compute/ddl.sql
```

### 3) Seed Postgres from raw files

Direct command:

```bash
DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/aws_compute" \
node compute/seed.ts
```

### 4) (Optional) Keep only major regions

```bash
DATABASE_URL="postgres://USER:PASSWORD@localhost:5432/aws_compute" \
node compute/cleanup-regions.ts
```

## Querying examples

Once seeded, query views such as:

- `v_service_catalog`
- `v_ec2_instances`
- `v_lambda`

Example:

```sql
SELECT
  "instanceType",
  "regionCode",
  "hourlyPriceUsd",
  "monthlyPriceUsd"
FROM v_ec2_instances
WHERE "termType" = 'OnDemand'
  AND "operatingSystem" = 'Linux'
  AND "tenancy" = 'Shared'
ORDER BY "hourlyPriceUsd" ASC
LIMIT 20;
```

## Notes

- AWS data collection is network-heavy and can take a long time.
- Seeding large datasets may require substantial disk and memory.
- `DATABASE_URL` must be set before running scripts that access Postgres.
