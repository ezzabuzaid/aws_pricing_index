# GCP pricing semantic layer (OOP)

A typed, per-service pricing layer over the raw Catalog API snapshots in `gcp/`. Turns deeply-nested SKU JSON into uniform `NormalizedPrice` rows and per-service monthly `estimate()`s.

## Design patterns

| Pattern | Where | Why |
|---------|-------|-----|
| **Strategy** | `strategies/<service>.ts` (one class per service) | Each GCP service prices differently; each class encapsulates its own SKU selection + cost model |
| **Template Method** | `ServicePricingStrategy.normalize()` in `strategy.ts` | Shared flatten/region-explode skeleton; subclasses fill the `isRelevant()` hook |
| **Adapter** | `sku.ts` | Adapts raw Catalog SKU JSON (`units`/`nanos`, `tieredRates`) → normalized primitives |
| **Factory / Registry** | `registry.ts` | Resolve a strategy by `serviceId`, loading its `gcp/<slug>.json` |

## Files

- `types.ts` — `RawSku`/`ServiceFile` (Catalog shape) + `NormalizedPrice`, `EstimateSpec`, `EstimateResult`.
- `sku.ts` — Adapter helpers (`skuUnitPriceUsd`, `skuTiers`, `skuRegions`, …).
- `strategy.ts` — abstract `ServicePricingStrategy` (Template Method `normalize()`, hooks `isRelevant()` / `estimate()`).
- `strategies/<slug>.ts` — 19 concrete strategies.
- `registry.ts` — the Factory wiring all strategies by `serviceId`.
- `demo.ts` — end-to-end smoke test.

## Usage

```bash
node src/providers/gcp/pricing/demo.ts
```

```ts
import { getStrategy, allStrategies } from './registry.ts';

const ce = getStrategy('6F81-5844-456A');         // Compute Engine
ce.normalize();                                   // NormalizedPrice[] — every SKU × region
ce.estimate({ region: 'us-central1', family: 'E2', vcpus: 4, ramGib: 16, bootDiskGib: 100, diskType: 'Balanced' });

for (const s of allStrategies()) console.log(s.serviceName, s.normalize().length);
```

`estimate(spec)` takes service-specific keys (always including `region`) — e.g. Cloud SQL wants `{ engine, availability, vcpu, ramGib, storageGib }`, BigQuery `{ activeStorageGiB, longTermStorageGiB, queryTiB, streamingGiB }`. See each strategy's `estimate()` for its spec. 18 services implement `estimate()`; **Gemini API is normalize-only** (pure per-token usage, no monthly-held resource — no estimate faked).

## Adding a service

1. Add it to `src/providers/gcp/services.ts` and re-run the fetcher so `gcp/<slug>.json` exists.
2. Add `strategies/<slug>.ts` extending `ServicePricingStrategy` (set `serviceId`/`serviceName`, override `isRelevant()`, implement `estimate()` if it has a clean model).
3. Add one line to `ENTRIES` in `registry.ts`.

## Notes

- Runs under plain `node` (type-stripping) — no parameter properties or non-erasable TS.
- List prices only (same as the Catalog API source); no contract/SUD pricing. `tiers[]` is preserved per row even when the base rate is `$0` (free-allowance SKUs).
- Estimates use the marginal tier rate and do not subtract free tiers — conservative and explicit (documented per strategy in `EstimateResult.assumptions`).
