export interface AWSPricingFile {
  formatVersion?: string;
  disclaimer?: string;
  offerCode: string;
  version?: string;
  publicationDate?: string;
  products: Record<
    string,
    {
      sku: string;
      productFamily?: string;
      attributes: Record<string, string>;
    }
  >;
  terms?: {
    OnDemand?: Record<string, Record<string, PricingTermData>>;
    Reserved?: Record<string, Record<string, PricingTermData>>;
    [key: string]: Record<string, Record<string, PricingTermData>> | undefined;
  };
}

export interface PricingTermData {
  offerTermCode: string;
  sku: string;
  effectiveDate?: string;
  priceDimensions: Record<
    string,
    {
      rateCode: string;
      description?: string;
      beginRange?: string;
      endRange?: string;
      unit: string;
      pricePerUnit: Record<string, string>;
      appliesTo?: string[];
    }
  >;
  termAttributes?: Record<string, string>;
}

export interface ProductRecord {
  sku: string;
  serviceCode: string;
  regionCode: string;
  productFamily: string | null;
}

export interface AttributeRecord {
  productId: number;
  name: string;
  value: string;
  dataType: string;
}

export interface PricingTermRecord {
  productId: number;
  termType: string;
  offerTermCode: string;
  sku: string;
  effectiveDate: Date | null;
}

export interface PriceDimensionRecord {
  pricingTermId: number;
  rateCode: string;
  description: string | null;
  beginRange: string | null;
  endRange: string | null;
  unit: string;
  pricePerUnitUsd: number | null;
  currency: string;
  originalPricePerUnit: string;
}

export interface TermAttributeRecord {
  pricingTermId: number;
  attributeName: string;
  attributeValue: string;
}
