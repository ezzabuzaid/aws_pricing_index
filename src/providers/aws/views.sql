CREATE VIEW IF NOT EXISTS v_ec2_instances AS
SELECT
  p.sku,
  pr.regionCode,
  MAX(CASE WHEN pa.name = 'instanceType'    THEN pa.value END) AS instanceType,
  MAX(CASE WHEN pa.name = 'vcpu'            THEN pa.value END) AS vcpu,
  MAX(CASE WHEN pa.name = 'memory'          THEN pa.value END) AS memory,
  MAX(CASE WHEN pa.name = 'operatingSystem' THEN pa.value END) AS operatingSystem,
  MAX(CASE WHEN pa.name = 'tenancy'         THEN pa.value END) AS tenancy,
  MAX(CASE WHEN pa.name = 'instanceFamily'  THEN pa.value END) AS instanceFamily,
  pr.termType,
  pr.pricePerUnit        AS hourlyPriceUsd,
  pr.pricePerUnit * 730  AS monthlyPriceUsd
FROM product p
JOIN price pr ON pr.productId = p.id AND pr.unit IN ('Hrs', 'Hours')
LEFT JOIN product_attribute pa ON pa.productId = p.id
WHERE p.serviceCode = 'AmazonEC2'
  AND p.productFamily IN ('Compute Instance', 'Compute Instance (bare metal)')
GROUP BY pr.id;

CREATE VIEW IF NOT EXISTS v_lambda AS
SELECT
  p.sku,
  pr.regionCode,
  MAX(CASE WHEN pa.name = 'group'      THEN pa.value END) AS usageGroup,
  MAX(CASE WHEN pa.name = 'usagetype'  THEN pa.value END) AS usageType,
  pr.unit,
  pr.pricePerUnit,
  pr.termType
FROM product p
JOIN price pr ON pr.productId = p.id
LEFT JOIN product_attribute pa ON pa.productId = p.id
WHERE p.serviceCode = 'AWSLambda'
GROUP BY pr.id;
