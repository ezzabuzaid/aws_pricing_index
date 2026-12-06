import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SqliteIndexer } from '../src/core/indexer.ts';
import { HetznerProvider } from '../src/providers/hetzner/index.ts';
import { hetznerNormalize } from '../src/providers/hetzner/adapter.ts';

const fixtureDir = join(import.meta.dirname, 'fixtures', 'hetzner');

test('hetzner adapter maps server types to canonical products in the source currency with region on price', async () => {
  const products: Awaited<ReturnType<typeof collect>> = await collect();
  async function collect() {
    const out = [];
    for await (const product of hetznerNormalize(fixtureDir)) out.push(product);
    return out;
  }

  const server = products.find((p) => p.sku === 'server:cx22');
  assert.ok(server, 'cx22 server product exists');
  assert.equal(server.serviceCode, 'server');
  assert.equal(server.attributes.find((a) => a.name === 'cores')?.value, '2');
  assert.equal(server.attributes.find((a) => a.name === 'hetznerCategory')?.value, 'regular_purpose', 'native category preserved');

  const locations = new Set(server.prices.map((price) => price.regionCode));
  assert.deepEqual([...locations].sort(), ['ash', 'fsn1'], 'one server type spans multiple locations');
  for (const price of server.prices) {
    assert.equal(price.currency, 'USD', 'currency comes from pricing.json, not hardcoded');
    assert.ok(['h', 'mo'].includes(price.unit), 'hourly and monthly units');
    assert.ok(typeof price.pricePerUnit === 'number' && price.pricePerUnit > 0);
  }
  assert.ok(server.prices.some((p) => p.termAttributes?.available === 'true'), 'per-location availability captured');

  assert.ok(products.some((p) => p.serviceCode === 'load_balancer'), 'load balancer products present');
  assert.ok(products.some((p) => p.sku === 'volume'), 'volume product present');
  assert.ok(products.some((p) => p.sku === 'floating_ip:ipv4'), 'floating IPs no longer dropped');
  assert.ok(products.some((p) => p.sku === 'server_backup'), 'server backup no longer dropped');
});

test('hetzner provider indexes into sqlite and v_hetzner_servers is queryable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'hetzner-'));
  const dbPath = join(dir, 'hetzner.sqlite');
  try {
    const indexer = new SqliteIndexer(dbPath, HetznerProvider.viewsSql);
    const stats = await indexer.index(hetznerNormalize(fixtureDir));
    assert.ok(stats.products >= 5, 'servers + lb + volume + image + ip indexed');

    const db = new DatabaseSync(dbPath);
    const rows = db
      .prepare(`SELECT serverType, cores, memoryGb, location, price, currency FROM v_hetzner_servers WHERE unit = 'mo' ORDER BY serverType, location`)
      .all() as { serverType: string; cores: string; location: string; price: number; currency: string }[];

    assert.ok(rows.length >= 3, 'monthly rows for each server×location');
    const cx22 = rows.find((row) => row.serverType === 'cx22' && row.location === 'fsn1');
    assert.ok(cx22, 'cx22@fsn1 queryable through the view');
    assert.equal(cx22.cores, '2');
    assert.equal(cx22.price, 3.85, 'net monthly price surfaced');
    assert.equal(cx22.currency, 'USD', 'currency surfaced from source');

    const typed = db
      .prepare(`SELECT category, vcpu, memoryGb FROM product WHERE sku = 'server:cx22'`)
      .get() as { category: string; vcpu: number; memoryGb: number };
    assert.deepEqual({ ...typed }, { category: 'compute', vcpu: 2, memoryGb: 4 }, 'comparability core populated');

    const geo = db
      .prepare(
        `SELECT DISTINCT r.country, r.continent FROM price pr JOIN region r ON r.regionCode = pr.regionCode WHERE pr.regionCode = 'fsn1'`,
      )
      .get() as { country: string; continent: string };
    assert.deepEqual({ ...geo }, { country: 'DE', continent: 'Europe' }, 'region dimension joins');

    const hourly = db
      .prepare(`SELECT DISTINCT unitCanonical FROM price WHERE unit = 'h'`)
      .get() as { unitCanonical: string };
    assert.equal(hourly.unitCanonical, 'hour', 'unit normalized');

    const fts = db.prepare(`SELECT sku FROM product_fts WHERE product_fts MATCH 'cx22'`).all() as { sku: string }[];
    assert.ok(fts.some((row) => row.sku === 'server:cx22'), 'full-text search finds the product');
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
