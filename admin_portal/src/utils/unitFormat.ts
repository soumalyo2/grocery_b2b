export function pluralizeUnit(unit: string): string {
  const clean = (unit || 'Unit').trim();
  if (!clean) return 'Units';
  if (/(ch|sh|x|s|z)$/i.test(clean)) return `${clean}es`;
  return `${clean}s`;
}

export function formatUnitQty(qty: number, unit: string): string {
  const n = Number(qty || 0);
  const label = Math.abs(n) === 1 ? (unit || 'Unit').trim() : pluralizeUnit(unit);
  return `${n} ${label}`;
}
