# Cloud Pricing Index

A provider-agnostic pipeline that fetches public cloud **list prices** and indexes them into queryable SQLite, with agent-friendly SQL views. One canonical model, one indexer, one CLI — adding a cloud provider is a small, isolated extension.

## Architecture

Everything normalizes into a single **canonical model** (`product` + an open `product_attribute` key/value bag + `price`), then a shared indexer writes it to a per-provider SQLite file. Provider differences are absorbed by composition, not special-casing:

| Pattern | Where | Role |
|---|---|---|
| **Adapter** | `src/providers/<id>/adapter.ts` | the only place a provider's native shape is mapped to canonical |
| **Strategy + Registry** | `PricingProvider` + `src/core/registry.ts` | providers are interchangeable; the CLI is generic over the registry |
| **Template Method** | `src/core/pipeline.ts` + `indexer.ts` | identical fetch → normalize → index for every provider |
| **EAV attribute bag** | `product_attribute(name,value)` | each provider expresses its own facets in data, schema unchanged |
| **Provider views** | `src/providers/<id>/views.sql` | typed querying (e.g. `v_ec2_instances`) per provider, core untouched |

Why this matters: AWS publishes ~20 typed attributes per product; GCP gives a free-text description + a few category fields. The canonical core stays stable; the differences live in the attribute bag + each provider's adapter and views.

**Comparability core:** beyond the bag, every product carries typed canonical fields where derivable — `category` (compute/database/storage/…), `vcpu`, `memoryGb` — and every price carries `unitCanonical` (`Hrs`/`h` → `hour`). A `region` dimension maps provider codes to country/continent (`us-east-1`, `europe-west3`, `fsn1` → joinable geo), and `product_fts` (FTS5) gives instant full-text search over descriptions. Fields that can't be honestly derived stay NULL (e.g. GCP SKUs have no machine shape).

## Layout

```
src/core/        types · interfaces · registry · indexer · pipeline · ddl.sql · db · utils
src/providers/
  aws/           index · fetcher · adapter · views.sql · types · config
  gcp/           index · fetcher · adapter · views.sql · services · pricing/ (per-service estimators)
src/cli/         ingest.ts (clack + flags) · providers.ts (composition root)
legacy/postgres/ original AWS→Postgres seeder (deprecated, kept for reference)
tests/           black-box adapter + indexer tests
aws/  gcp/       raw price snapshots (per provider)
*_pricing.sqlite the built indexes
```

## Usage

```bash
npm run ingest                              # interactive (pick provider → action → scope)
node src/cli/ingest.ts -p gcp -a index -y   # non-interactive: build the GCP index
node src/cli/ingest.ts -p aws -a all  -y    # fetch + index AWS
node src/cli/ingest.ts --help               # flags
```

- **Actions:** `all` (fetch + index) · `fetch` (download raw) · `index` (build DB from existing raw data).
- **Scope** (`--scope`): GCP = `all` or `<serviceId,…>` (default = curated list in `src/providers/gcp/services.ts`); AWS = `all` or `<region,…>`.
- **Auth:** GCP fetch uses your `gcloud` token (or `GCP_API_KEY`); AWS Price List is public.

Query an index with any SQLite client:

```bash
sqlite3 gcp_pricing.sqlite "SELECT * FROM v_gcp_compute WHERE region='us-central1' AND usageType='OnDemand' LIMIT 5;"
sqlite3 aws_pricing.sqlite "SELECT instanceType,hourlyPriceUsd FROM v_ec2_instances WHERE operatingSystem='Linux' LIMIT 5;"
```

Every index also has the shared `v_service_catalog`, plus the canonical `product` / `product_attribute` / `price` tables.

## Develop

```bash
npm test         # black-box adapter + indexer tests (node:test)
npm run typecheck  # tsc --noEmit (types are editor/CI only; runtime strips them)
```

## Adding a provider

Create `src/providers/<id>/` with:
1. `fetcher.ts` — download raw price data into `<id>/`.
2. `adapter.ts` — `AsyncIterable<CanonicalProduct>` from the raw data.
3. `views.sql` — optional typed views over the canonical tables.
4. `index.ts` — the `PricingProvider` ({ id, displayName, viewsSql, fetch, normalize }).

Then register it in `src/cli/providers.ts`. No change to `src/core/`. The CLI lists it automatically.

> `src/providers/hetzner/` is the reference example: ~4 small files mapping `server_type` → product, hardware → attributes, `prices[].location` → EUR price rows. Its fetch needs `HCLOUD_TOKEN` (read-only token from console.hetzner.cloud).

Note on currency: the canonical `price.pricePerUnit` is currency-neutral with a `currency` column (AWS/GCP = USD, Hetzner = net EUR — both are pre-tax list prices).
