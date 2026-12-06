-- Hetzner list prices are net (pre-tax) in the account's native currency (see pr.currency).
CREATE VIEW IF NOT EXISTS v_hetzner_servers AS
SELECT
  MAX(CASE WHEN pa.name = 'name'           THEN pa.value END) AS serverType,
  MAX(CASE WHEN pa.name = 'cores'          THEN pa.value END) AS cores,
  MAX(CASE WHEN pa.name = 'memoryGb'       THEN pa.value END) AS memoryGb,
  MAX(CASE WHEN pa.name = 'diskGb'         THEN pa.value END) AS diskGb,
  MAX(CASE WHEN pa.name = 'cpuType'        THEN pa.value END) AS cpuType,
  MAX(CASE WHEN pa.name = 'architecture'   THEN pa.value END) AS architecture,
  MAX(CASE WHEN pa.name = 'hetznerCategory' THEN pa.value END) AS hetznerCategory,
  MAX(CASE WHEN pa.name = 'deprecated'     THEN pa.value END) AS deprecated,
  pr.regionCode AS location,
  pr.unit,
  pr.pricePerUnit AS price,
  pr.currency
FROM product p
JOIN price pr ON pr.productId = p.id
LEFT JOIN product_attribute pa ON pa.productId = p.id
WHERE p.serviceCode = 'server'
GROUP BY pr.id;

CREATE VIEW IF NOT EXISTS v_hetzner_load_balancers AS
SELECT
  MAX(CASE WHEN pa.name = 'name'           THEN pa.value END) AS lbType,
  MAX(CASE WHEN pa.name = 'maxConnections' THEN pa.value END) AS maxConnections,
  MAX(CASE WHEN pa.name = 'maxServices'    THEN pa.value END) AS maxServices,
  MAX(CASE WHEN pa.name = 'maxAssignedCertificates' THEN pa.value END) AS maxAssignedCertificates,
  pr.regionCode AS location,
  pr.unit,
  pr.pricePerUnit AS price,
  pr.currency
FROM product p
JOIN price pr ON pr.productId = p.id
LEFT JOIN product_attribute pa ON pa.productId = p.id
WHERE p.serviceCode = 'load_balancer'
GROUP BY pr.id;
