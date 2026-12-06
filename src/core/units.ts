// Canonical labels for provider-native billing units. Unmapped units pass through lowercased,
// so unitCanonical is always populated and grouping by it never silently drops rows.
const UNIT_MAP: Record<string, string> = {
  hrs: 'hour',
  hours: 'hour',
  h: 'hour',
  hr: 'hour',
  mo: 'month',
  month: 'month',
  'gb.mo': 'gb_month',
  'gb-mo': 'gb_month',
  'giby.mo': 'gib_month',
  'gib.mo': 'gib_month',
  'giby.h': 'gib_hour',
  'gib.h': 'gib_hour',
  'gb.h': 'gb_hour',
  quantity: 'count',
  count: 'count',
  requests: 'request',
  request: 'request',
  queries: 'request',
  gb: 'gb',
  giby: 'gib',
  tiby: 'tib',
};

export function canonicalUnit(unit: string | null | undefined): string | null {
  if (!unit) return null;
  const key = unit.trim().toLowerCase();
  return UNIT_MAP[key] ?? key;
}
