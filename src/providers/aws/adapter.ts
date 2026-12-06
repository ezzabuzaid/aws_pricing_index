import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { CanonicalAttribute, CanonicalCategory, CanonicalPrice, CanonicalProduct } from '../../core/types.ts';
import { inferDataType } from '../../core/utils.ts';
import { ALLOWED_SERVICES, REGION_NAMES, SERVICE_CATEGORIES } from './config.ts';
import type { AWSPricingFile } from './types.ts';

function parseVcpu(value: string | undefined): number | null {
  const parsed = value == null ? NaN : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseMemoryGb(value: string | undefined): number | null {
  const match = value?.replaceAll(',', '').match(/^([\d.]+)\s*GiB$/i);
  const parsed = match?.[1] == null ? NaN : Number.parseFloat(match[1]);
  return Number.isFinite(parsed) ? parsed : null;
}

function productPrices(data: AWSPricingFile, sku: string, regionCode: string): CanonicalPrice[] {
  const prices: CanonicalPrice[] = [];
  if (!data.terms) return prices;
  for (const [termType, termData] of Object.entries(data.terms)) {
    const skuTerms = termData?.[sku];
    if (!skuTerms) continue;
    for (const term of Object.values(skuTerms)) {
      for (const dim of Object.values(term.priceDimensions)) {
        const original = Object.values(dim.pricePerUnit)[0] ?? null;
        const currency = Object.keys(dim.pricePerUnit)[0] ?? 'USD';
        const parsed = original == null ? null : Number.parseFloat(original);
        const termAttributes = dim.appliesTo?.length
          ? { ...(term.termAttributes ?? {}), appliesTo: JSON.stringify(dim.appliesTo) }
          : term.termAttributes;
        prices.push({
          regionCode,
          termType,
          offerTermCode: term.offerTermCode,
          rateCode: dim.rateCode,
          description: dim.description ?? null,
          beginRange: dim.beginRange ?? null,
          endRange: dim.endRange ?? null,
          unit: dim.unit,
          pricePerUnit: parsed != null && Number.isNaN(parsed) ? null : parsed,
          currency,
          effectiveDate: term.effectiveDate ?? null,
          termAttributes,
        });
      }
    }
  }
  return prices;
}

export function* awsFileToCanonical(data: AWSPricingFile, regionCode: string, fallbackCode: string): Iterable<CanonicalProduct> {
  if (!data.products) return;
  const serviceCode = data.offerCode || fallbackCode;
  for (const product of Object.values(data.products)) {
    const attributes: CanonicalAttribute[] = Object.entries(product.attributes ?? {})
      .filter(([, value]) => value != null && value !== '')
      .map(([name, value]) => ({ name, value: String(value), dataType: inferDataType(String(value)) }));
    // AWS offer files carry no description; synthesize a searchable one (else product_fts is empty for AWS).
    const a = product.attributes ?? {};
    const description =
      [serviceCode, product.productFamily, a.instanceType, a.operatingSystem, a.usagetype].filter(Boolean).join(' ') || null;
    yield {
      sku: product.sku,
      serviceCode,
      serviceDisplayName: serviceCode,
      productFamily: product.productFamily ?? null,
      description,
      category: (SERVICE_CATEGORIES[serviceCode] as CanonicalCategory | undefined) ?? 'other',
      vcpu: parseVcpu(product.attributes?.vcpu),
      memoryGb: parseMemoryGb(product.attributes?.memory),
      attributes,
      prices: productPrices(data, product.sku, regionCode),
    };
  }
}

export async function* awsNormalize(awsDir: string, regionScope?: string): AsyncIterable<CanonicalProduct> {
  const majorRegions = new Set(Object.keys(REGION_NAMES));
  const wanted =
    regionScope && regionScope !== 'all'
      ? new Set(regionScope.split(',').map((s) => s.trim()).filter(Boolean))
      : null;

  const entries = await readdir(awsDir, { withFileTypes: true });
  const regions = entries
    .filter((entry) => entry.isDirectory() && majorRegions.has(entry.name) && (!wanted || wanted.has(entry.name)))
    .map((entry) => entry.name);

  const allowed = new Set(ALLOWED_SERVICES);
  for (const region of regions) {
    const files = await readdir(join(awsDir, region));
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const serviceCode = file.replace('.json', '');
      if (!allowed.has(serviceCode)) continue;
      const data: AWSPricingFile = JSON.parse(await readFile(join(awsDir, region, file), 'utf8'));
      yield* awsFileToCanonical(data, region, serviceCode);
    }
  }
}
