// Geo metadata for known region codes across providers. Codes not listed simply
// have no row in the region dimension (LEFT JOIN yields NULL geo — honest, not guessed).

export interface RegionGeo {
  country: string;
  continent: string;
  city?: string;
}

export const REGION_GEO: Record<string, RegionGeo> = {
  // AWS
  'us-east-1': { country: 'US', continent: 'North America', city: 'N. Virginia' },
  'us-east-2': { country: 'US', continent: 'North America', city: 'Ohio' },
  'eu-west-1': { country: 'IE', continent: 'Europe', city: 'Dublin' },
  'eu-west-2': { country: 'GB', continent: 'Europe', city: 'London' },
  'eu-central-1': { country: 'DE', continent: 'Europe', city: 'Frankfurt' },
  'ap-southeast-1': { country: 'SG', continent: 'Asia', city: 'Singapore' },
  'ap-southeast-2': { country: 'AU', continent: 'Oceania', city: 'Sydney' },
  'ap-northeast-1': { country: 'JP', continent: 'Asia', city: 'Tokyo' },
  'me-south-1': { country: 'BH', continent: 'Middle East', city: 'Bahrain' },
  'me-central-1': { country: 'AE', continent: 'Middle East', city: 'UAE' },

  // GCP
  'us-central1': { country: 'US', continent: 'North America', city: 'Iowa' },
  'us-east1': { country: 'US', continent: 'North America', city: 'South Carolina' },
  'us-east4': { country: 'US', continent: 'North America', city: 'N. Virginia' },
  'us-east5': { country: 'US', continent: 'North America', city: 'Columbus' },
  'us-west1': { country: 'US', continent: 'North America', city: 'Oregon' },
  'us-west2': { country: 'US', continent: 'North America', city: 'Los Angeles' },
  'us-west3': { country: 'US', continent: 'North America', city: 'Salt Lake City' },
  'us-west4': { country: 'US', continent: 'North America', city: 'Las Vegas' },
  'us-south1': { country: 'US', continent: 'North America', city: 'Dallas' },
  'northamerica-northeast1': { country: 'CA', continent: 'North America', city: 'Montréal' },
  'northamerica-northeast2': { country: 'CA', continent: 'North America', city: 'Toronto' },
  'southamerica-east1': { country: 'BR', continent: 'South America', city: 'São Paulo' },
  'southamerica-west1': { country: 'CL', continent: 'South America', city: 'Santiago' },
  'europe-west1': { country: 'BE', continent: 'Europe', city: 'St. Ghislain' },
  'europe-west2': { country: 'GB', continent: 'Europe', city: 'London' },
  'europe-west3': { country: 'DE', continent: 'Europe', city: 'Frankfurt' },
  'europe-west4': { country: 'NL', continent: 'Europe', city: 'Eemshaven' },
  'europe-west6': { country: 'CH', continent: 'Europe', city: 'Zürich' },
  'europe-west8': { country: 'IT', continent: 'Europe', city: 'Milan' },
  'europe-west9': { country: 'FR', continent: 'Europe', city: 'Paris' },
  'europe-west10': { country: 'DE', continent: 'Europe', city: 'Berlin' },
  'europe-west12': { country: 'IT', continent: 'Europe', city: 'Turin' },
  'europe-central2': { country: 'PL', continent: 'Europe', city: 'Warsaw' },
  'europe-north1': { country: 'FI', continent: 'Europe', city: 'Hamina' },
  'europe-north2': { country: 'SE', continent: 'Europe', city: 'Stockholm' },
  'europe-southwest1': { country: 'ES', continent: 'Europe', city: 'Madrid' },
  'asia-east1': { country: 'TW', continent: 'Asia', city: 'Changhua' },
  'asia-east2': { country: 'HK', continent: 'Asia', city: 'Hong Kong' },
  'asia-northeast1': { country: 'JP', continent: 'Asia', city: 'Tokyo' },
  'asia-northeast2': { country: 'JP', continent: 'Asia', city: 'Osaka' },
  'asia-northeast3': { country: 'KR', continent: 'Asia', city: 'Seoul' },
  'asia-south1': { country: 'IN', continent: 'Asia', city: 'Mumbai' },
  'asia-south2': { country: 'IN', continent: 'Asia', city: 'Delhi' },
  'asia-southeast1': { country: 'SG', continent: 'Asia', city: 'Singapore' },
  'asia-southeast2': { country: 'ID', continent: 'Asia', city: 'Jakarta' },
  'australia-southeast1': { country: 'AU', continent: 'Oceania', city: 'Sydney' },
  'australia-southeast2': { country: 'AU', continent: 'Oceania', city: 'Melbourne' },
  'me-central1': { country: 'QA', continent: 'Middle East', city: 'Doha' },
  'me-central2': { country: 'SA', continent: 'Middle East', city: 'Dammam' },
  'me-west1': { country: 'IL', continent: 'Middle East', city: 'Tel Aviv' },
  'africa-south1': { country: 'ZA', continent: 'Africa', city: 'Johannesburg' },
  'northamerica-south1': { country: 'MX', continent: 'North America', city: 'Querétaro' },
  'us-central2': { country: 'US', continent: 'North America', city: 'Oklahoma' },
  'us-east7': { country: 'US', continent: 'North America' },
  'us-west8': { country: 'US', continent: 'North America' },
  'asia-southeast3': { country: '', continent: 'Asia' },
  'asia-southeast4': { country: '', continent: 'Asia' },
  'europe-west5': { country: '', continent: 'Europe' },
  'europe-north3': { country: '', continent: 'Europe' },

  // Hetzner
  fsn1: { country: 'DE', continent: 'Europe', city: 'Falkenstein' },
  nbg1: { country: 'DE', continent: 'Europe', city: 'Nuremberg' },
  hel1: { country: 'FI', continent: 'Europe', city: 'Helsinki' },
  ash: { country: 'US', continent: 'North America', city: 'Ashburn' },
  hil: { country: 'US', continent: 'North America', city: 'Hillsboro' },
  sin: { country: 'SG', continent: 'Asia', city: 'Singapore' },
};
