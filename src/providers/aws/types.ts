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
  terms?: Record<string, Record<string, Record<string, PricingTermData>>>;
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
