import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { applyBulkLoadPragmas, openDb } from './db.ts';
import { inferDataType } from './utils.ts';
import { canonicalUnit } from './units.ts';
import { REGION_GEO } from './regions.ts';
import type { CanonicalProduct, IndexStats } from './types.ts';

const DDL_PATH = join(import.meta.dirname, 'ddl.sql');

const PERF_INDEXES = [
  'CREATE INDEX IF NOT EXISTS product_serviceCode_idx ON product(serviceCode)',
  'CREATE INDEX IF NOT EXISTS product_attribute_productId_idx ON product_attribute(productId)',
  'CREATE INDEX IF NOT EXISTS product_attribute_name_value_idx ON product_attribute(name, value)',
  'CREATE INDEX IF NOT EXISTS price_productId_idx ON price(productId)',
  'CREATE INDEX IF NOT EXISTS price_region_idx ON price(regionCode)',
  'CREATE INDEX IF NOT EXISTS price_unit_idx ON price(unit)',
  'CREATE INDEX IF NOT EXISTS price_unitCanonical_idx ON price(unitCanonical)',
  'CREATE INDEX IF NOT EXISTS price_price_idx ON price(pricePerUnit)',
  'CREATE INDEX IF NOT EXISTS product_category_idx ON product(category)',
];

// Provider-agnostic: writes any stream of CanonicalProduct into a fresh SQLite index
// using the shared schema, then layers the provider's own typed views on top.
export class SqliteIndexer {
  readonly #dbPath: string;
  readonly #viewsSql: string;

  constructor(dbPath: string, viewsSql = '') {
    this.#dbPath = dbPath;
    this.#viewsSql = viewsSql;
  }

  async index(products: AsyncIterable<CanonicalProduct>): Promise<IndexStats> {
    const db = openDb(this.#dbPath);
    try {
      applyBulkLoadPragmas(db);
      this.#reset(db);
      db.exec(readFileSync(DDL_PATH, 'utf8'));

      const stats = await this.#load(db, products);

      for (const sql of PERF_INDEXES) db.exec(sql);
      this.#fillRegionDimension(db);
      this.#buildFullTextIndex(db);
      if (this.#viewsSql.trim()) db.exec(this.#viewsSql);
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      return stats;
    } finally {
      db.close();
    }
  }

  // Full wipe so a rebuild can't leave stale objects behind (e.g. a renamed table from an
  // older schema). Drops every view, the FTS virtual table, then all remaining user tables.
  #reset(db: DatabaseSync): void {
    db.exec('PRAGMA foreign_keys = OFF');
    const views = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'view'`).all() as { name: string }[];
    for (const { name } of views) db.exec(`DROP VIEW IF EXISTS "${name}"`);
    db.exec('DROP TABLE IF EXISTS product_fts');
    const tables = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '%fts%'`)
      .all() as { name: string }[];
    for (const { name } of tables) db.exec(`DROP TABLE IF EXISTS "${name}"`);
  }

  #fillRegionDimension(db: DatabaseSync): void {
    const insert = db.prepare('INSERT OR IGNORE INTO region (regionCode, country, continent, city) VALUES (?, ?, ?, ?)');
    const codes = db.prepare('SELECT DISTINCT regionCode FROM price').all() as { regionCode: string }[];
    for (const { regionCode } of codes) {
      const geo = REGION_GEO[regionCode];
      if (geo) insert.run(regionCode, geo.country, geo.continent, geo.city ?? null);
    }
  }

  #buildFullTextIndex(db: DatabaseSync): void {
    db.exec(`CREATE VIRTUAL TABLE product_fts USING fts5(description, sku UNINDEXED, content='product', content_rowid='id')`);
    db.exec(`INSERT INTO product_fts (rowid, description, sku) SELECT id, COALESCE(description, ''), sku FROM product`);
  }

  async #load(db: DatabaseSync, products: AsyncIterable<CanonicalProduct>): Promise<IndexStats> {
    const upsertProduct = db.prepare(
      `INSERT INTO product (sku, serviceCode, serviceDisplayName, productFamily, description, category, vcpu, memoryGb)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(sku) DO UPDATE SET serviceCode = excluded.serviceCode
       RETURNING id`,
    );
    const insertAttribute = db.prepare(
      `INSERT OR IGNORE INTO product_attribute (productId, name, value, dataType) VALUES (?, ?, ?, ?)`,
    );
    const insertPrice = db.prepare(
      `INSERT OR IGNORE INTO price
        (productId, regionCode, termType, offerTermCode, rateCode, description, beginRange, endRange,
         unit, unitCanonical, pricePerUnit, currency, effectiveDate, tiersJson, termAttributesJson)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    const stats: IndexStats = { products: 0, attributes: 0, prices: 0 };
    db.exec('BEGIN');
    try {
      for await (const product of products) {
        const { id } = upsertProduct.get(
          product.sku,
          product.serviceCode,
          product.serviceDisplayName,
          product.productFamily,
          product.description,
          product.category ?? null,
          product.vcpu ?? null,
          product.memoryGb ?? null,
        ) as { id: number };
        stats.products++;

        for (const attr of product.attributes) {
          if (attr.value === '' || attr.value == null) continue;
          insertAttribute.run(id, attr.name, attr.value, attr.dataType || inferDataType(attr.value));
          stats.attributes++;
        }

        for (const price of product.prices) {
          insertPrice.run(
            id,
            price.regionCode,
            price.termType,
            price.offerTermCode,
            price.rateCode,
            price.description,
            price.beginRange,
            price.endRange,
            price.unit,
            canonicalUnit(price.unit),
            price.pricePerUnit,
            price.currency,
            price.effectiveDate,
            price.tiers ? JSON.stringify(price.tiers) : null,
            price.termAttributes ? JSON.stringify(price.termAttributes) : null,
          );
          stats.prices++;
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return stats;
  }
}
