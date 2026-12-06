PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS product (
  id                 INTEGER PRIMARY KEY,
  sku                TEXT NOT NULL UNIQUE,
  serviceCode        TEXT NOT NULL,
  serviceDisplayName TEXT NOT NULL,
  productFamily      TEXT,
  description        TEXT,
  category           TEXT,
  vcpu               REAL,
  memoryGb           REAL
);

CREATE TABLE IF NOT EXISTS region (
  regionCode TEXT PRIMARY KEY,
  country    TEXT,
  continent  TEXT,
  city       TEXT
);

CREATE TABLE IF NOT EXISTS product_attribute (
  id        INTEGER PRIMARY KEY,
  productId INTEGER NOT NULL REFERENCES product(id),
  name      TEXT NOT NULL,
  value     TEXT,
  dataType  TEXT NOT NULL DEFAULT 'string',
  UNIQUE(productId, name)
);

CREATE TABLE IF NOT EXISTS price (
  id                 INTEGER PRIMARY KEY,
  productId          INTEGER NOT NULL REFERENCES product(id),
  regionCode         TEXT NOT NULL,
  termType           TEXT NOT NULL,
  offerTermCode      TEXT NOT NULL,
  rateCode           TEXT NOT NULL,
  description        TEXT,
  beginRange         TEXT,
  endRange           TEXT,
  unit               TEXT,
  unitCanonical      TEXT,
  pricePerUnit       REAL,
  currency           TEXT DEFAULT 'USD',
  effectiveDate      TEXT,
  tiersJson          TEXT,
  termAttributesJson TEXT,
  UNIQUE(productId, regionCode, termType, offerTermCode, rateCode)
);

CREATE VIEW IF NOT EXISTS v_service_catalog AS
SELECT
  p.serviceCode,
  p.serviceDisplayName,
  pr.regionCode,
  COUNT(DISTINCT p.id) AS productCount,
  COUNT(pr.id)         AS priceCount
FROM product p
LEFT JOIN price pr ON pr.productId = p.id
GROUP BY p.serviceCode, p.serviceDisplayName, pr.regionCode;
