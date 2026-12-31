import { LOOSE_SCALE, fromQtyMilli, toQtyMilli } from './looseQty';

export { LOOSE_SCALE, fromQtyMilli, toQtyMilli };

/**
 * Format milli-units for Warehouse Map UI & tables without float drift:
 * - Loose items: `23.000 kg`, `17.500 L`
 * - Packaged items: `112 Bags` (whole integer) or `112.5 Bags` if fractional
 */
export function formatWarehouseQty(qtyMilli: number, unit: string, isLoose: boolean): string {
  const safeMilli = Math.round(Number(qtyMilli) || 0);
  if (isLoose) {
    return `${(safeMilli / LOOSE_SCALE).toFixed(3)} ${unit}`;
  }
  const dec = safeMilli / LOOSE_SCALE;
  const formatted = Number.isInteger(dec) ? dec.toLocaleString('en-IN') : dec.toFixed(3);
  return `${formatted} ${unit}`;
}

/**
 * Compute stock valuation in integer paise from qtyMilli & ratePaise:
 * - Loose: ratePaise is per base unit (kg/L), so (qtyMilli * ratePaise) / 1000
 * - Packaged: ratePaise is per pack, so (qtyMilli / 1000) * ratePaise
 * Never inflates by 1000x.
 */
export function computeStockValuePaise(qtyMilli: number, ratePaise: number, isLoose: boolean): number {
  const safeMilli = Math.round(Number(qtyMilli) || 0);
  const safeRate = Math.round(Number(ratePaise) || 0);
  if (safeMilli <= 0 || safeRate <= 0) return 0;
  if (isLoose) {
    return Math.round((safeMilli * safeRate) / LOOSE_SCALE);
  }
  return Math.round((safeMilli / LOOSE_SCALE) * safeRate);
}
