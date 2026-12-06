export function inferDataType(value: string): string {
  if (!value || value.trim() === '') return 'string';
  if (['true', 'false', 'yes', 'no', 'True', 'False', 'Yes', 'No'].includes(value)) return 'boolean';
  if (!Number.isNaN(Number(value)) && value.trim() !== '') return 'number';
  if (!Number.isNaN(Date.parse(value)) && value.includes('-')) return 'date';
  return 'string';
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
