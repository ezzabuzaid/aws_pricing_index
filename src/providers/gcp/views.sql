CREATE VIEW IF NOT EXISTS v_gcp_prices AS
SELECT
  p.serviceCode        AS serviceId,
  p.serviceDisplayName AS serviceName,
  p.sku                AS skuId,
  p.description,
  MAX(CASE WHEN pa.name = 'resourceFamily' THEN pa.value END) AS resourceFamily,
  MAX(CASE WHEN pa.name = 'resourceGroup'  THEN pa.value END) AS resourceGroup,
  pr.termType          AS usageType,
  pr.regionCode        AS region,
  pr.unit              AS usageUnit,
  pr.pricePerUnit   AS unitPriceUsd,
  pr.tiersJson
FROM product p
JOIN price pr ON pr.productId = p.id
LEFT JOIN product_attribute pa ON pa.productId = p.id
GROUP BY pr.id;

CREATE VIEW IF NOT EXISTS v_gcp_service_catalog AS
SELECT
  p.serviceCode        AS serviceId,
  p.serviceDisplayName AS serviceName,
  COUNT(DISTINCT p.id) AS skuCount,
  COUNT(pr.id)         AS rowCount
FROM product p
LEFT JOIN price pr ON pr.productId = p.id
GROUP BY p.serviceCode, p.serviceDisplayName;

CREATE VIEW IF NOT EXISTS v_gcp_compute AS
SELECT * FROM v_gcp_prices WHERE serviceId = '6F81-5844-456A';
