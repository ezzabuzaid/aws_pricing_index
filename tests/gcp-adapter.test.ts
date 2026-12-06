import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getStrategy } from '../src/providers/gcp/pricing/registry.ts';
import { groupRowsToProducts } from '../src/providers/gcp/adapter.ts';

const gcpDir = join(process.cwd(), 'gcp');
const gkeFile = join(gcpDir, 'kubernetes-engine.json');

test('gcp adapter groups SKU rows into canonical products across regions', { skip: existsSync(gkeFile) ? false : 'no gcp/ data' }, () => {
  const strategy = getStrategy('CCD8-9BF1-090E', gcpDir);
  const products = groupRowsToProducts(strategy.normalize());

  assert.ok(products.length > 0, 'produces products');
  const regions = new Set<string>();
  for (const product of products) {
    assert.ok(product.sku, 'sku present');
    assert.equal(product.serviceCode, 'CCD8-9BF1-090E');
    for (const price of product.prices) {
      assert.ok(price.regionCode, 'region lives on the price');
      regions.add(price.regionCode);
    }
  }
  assert.ok(regions.size > 1, 'service covers multiple regions');
});
