// Web/Mobile development services only - core runtime services
export const ALLOWED_SERVICES = [
  // Compute & Containers
  'AmazonEC2', 'AWSLambda', 'AmazonECS', 'AmazonEKS', 'AmazonECR',

  // Databases
  'AmazonRDS', 'AmazonDynamoDB', 'AmazonElastiCache', 'AmazonDocDB', 'AmazonMemoryDB',

  // Storage
  'AmazonS3',

  // Networking & CDN
  'AmazonCloudFront', 'AWSELB', 'AmazonVPC', 'AmazonRoute53', 'AWSDataTransfer',

  // APIs & Integration
  'AmazonApiGateway', 'AWSAppSync',

  // Messaging
  'AWSQueueService', 'AmazonSNS', 'AmazonSES',

  // Auth
  'AmazonCognito', 'AWSSecretsManager',

  // Mobile/Web
  'AWSAmplify',
];

export const REGION_NAMES: Record<string, string> = {
  /* US */
  'us-east-1': 'US East (N. Virginia)',
  'us-east-2': 'US East (Ohio)',

  /* Europe */
  'eu-west-1': 'Europe (Ireland)',
  'eu-west-2': 'Europe (London)',
  'eu-central-1': 'Europe (Frankfurt)',

  /* Asia-Pacific */
  'ap-southeast-1': 'Asia Pacific (Singapore)',
  'ap-southeast-2': 'Asia Pacific (Sydney)',
  'ap-northeast-1': 'Asia Pacific (Tokyo)',

  /* Middle East */
  'me-south-1': 'Middle East (Bahrain)',
  'me-central-1': 'Middle East (UAE)',
};

export function inferDataType(value: string): string {
  if (!value || value.trim() === '') return 'string';

  if (
    ['true', 'false', 'yes', 'no', 'True', 'False', 'Yes', 'No'].includes(value)
  ) {
    return 'boolean';
  }

  if (!isNaN(Number(value)) && value.trim() !== '') {
    return 'number';
  }

  if (!isNaN(Date.parse(value)) && value.includes('-')) {
    return 'date';
  }

  return 'string';
}

export function chunk<T>(array: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    result.push(array.slice(i, i + size));
  }
  return result;
}
