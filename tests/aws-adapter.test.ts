import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { awsFileToCanonical } from '../src/providers/aws/adapter.ts';

const lambdaPath = join(process.cwd(), 'aws', 'us-east-1', 'AWSLambda.json');

test('aws adapter maps an offer file to canonical products with region on price', { skip: existsSync(lambdaPath) ? false : 'no aws/us-east-1/AWSLambda.json' }, () => {
  const data = JSON.parse(readFileSync(lambdaPath, 'utf8'));
  const products = [...awsFileToCanonical(data, 'us-east-1', 'AWSLambda')];

  assert.ok(products.length > 0, 'produces products');
  for (const product of products) {
    assert.ok(product.sku, 'sku present');
    assert.equal(product.serviceCode, 'AWSLambda');
    assert.ok(Array.isArray(product.attributes));
    for (const price of product.prices) {
      assert.equal(price.regionCode, 'us-east-1', 'region lives on the price');
      assert.ok(price.unit, 'price has a unit');
      assert.ok(price.pricePerUnit === null || typeof price.pricePerUnit === 'number');
    }
  }
  assert.ok(products.some((p) => p.prices.length > 0), 'at least one product is priced');
});
