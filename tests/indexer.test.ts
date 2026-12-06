import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SqliteIndexer } from '../src/core/indexer.ts';
import type { CanonicalProduct } from '../src/core/types.ts';

const fixtures: CanonicalProduct[] = [
  {
    sku: 'TEST-SKU-1',
    serviceCode: 'TestSvc',
    serviceDisplayName: 'Test Service',
    productFamily: 'Compute',
    description: 'test product',
    attributes: [{ name: 'vcpu', value: '4', dataType: 'number' }],
    prices: [
      { regionCode: 'r1', termType: 'OnDemand', offerTermCode: 't1', rateCode: 'r1c', description: null, beginRange: null, endRange: null, unit: 'h', pricePerUnit: 0.1, currency: 'USD', effectiveDate: null },
      { regionCode: 'r2', termType: 'OnDemand', offerTermCode: 't1', rateCode: 'r2c', description: null, beginRange: null, endRange: null, unit: 'h', pricePerUnit: 0.12, currency: 'USD', effectiveDate: null },
    ],
  },
];

test('indexer seeds canonical products into sqlite and v_service_catalog is queryable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pricing-'));
  const dbPath = join(dir, 'test.sqlite');
  try {
    async function* gen() {
      for (const product of fixtures) yield product;
    }
    const stats = await new SqliteIndexer(dbPath).index(gen());
    assert.deepEqual(stats, { products: 1, attributes: 1, prices: 2 });

    const db = new DatabaseSync(dbPath);
    const catalog = db.prepare('SELECT * FROM v_service_catalog').all();
    assert.ok(catalog.length > 0, 'service catalog has rows');
    const { c } = db.prepare('SELECT COUNT(*) AS c FROM price').get() as { c: number };
    assert.equal(c, 2, 'two price rows persisted');
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
