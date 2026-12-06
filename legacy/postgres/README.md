# Legacy — AWS pricing → PostgreSQL (deprecated)

The original AWS-only pipeline that seeded the AWS Price List into a normalized PostgreSQL schema. **Superseded** by the provider-agnostic, SQLite-based pipeline under `src/` (canonical `product` / `product_attribute` / `price` model, per-provider indexes).

Kept for reference only — not wired into the CLI and not maintained. The canonical model in `src/core/` could back a Postgres seeder later if needed.

## Files
- `db.ts` — `pg` Pool connection helpers (needs `DATABASE_URL`).
- `ddl.sql` — Postgres schema + views.
- `queries.ts` — array-UNNEST bulk-insert SQL.
- `seed.ts` — reads `aws/**` → seeds Postgres.
- `cleanup-regions.ts` — prune to major regions.
- `types.ts`, `utils.ts` — AWS offer-file types + allowed-services/region config (self-contained copy).

## Run (if you really need it)
```bash
DATABASE_URL="postgres://USER:PASS@localhost:5432/aws_compute" psql "$DATABASE_URL" -f legacy/postgres/ddl.sql
DATABASE_URL="postgres://USER:PASS@localhost:5432/aws_compute" node legacy/postgres/seed.ts
```
