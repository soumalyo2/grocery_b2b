export const LOOSE_SCALE = 1000;

export type LooseBaseUnit = 'kg' | 'L' | 'pcs';
export type LooseDisplayUnit = 'kg' | 'g' | 'L' | 'ml' | 'pcs';

/**
 * Convert a decimal quantity (e.g. 2.5) to integer milli-units (2500).
 * Validates finite, > 0, and at most 3 decimal places.
 */
export function toQtyMilli(value: number | string): number {
  const num = typeof value === 'string' ? Number(value.trim()) : Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Quantity must be a positive number');
  }
  const scaled = num * LOOSE_SCALE;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-4) {
    throw new Error('Quantity supports at most 3 decimal places');
  }
  if (rounded <= 0) {
    throw new Error('Quantity must be greater than 0');
  }
  return rounded;
}

/**
 * Convert integer milli-units (2500) to exact decimal value (2.5).
 */
export function fromQtyMilli(milli: number): number {
  if (!Number.isFinite(milli)) return 0;
  return Number((Math.round(milli) / LOOSE_SCALE).toFixed(3));
}

/**
 * Compute exact integer paise line total from milli-units and rate per base unit (paise).
 * Zero floating-point drift: e.g. 333 * 11200 / 1000 = 3729.6 -> 3730 paise (₹37.30).
 */
export function computeLineTotalPaise(qtyMilli: number, ratePerBaseUnitPaise: number): number {
  const safeMilli = Math.round(qtyMilli);
  const safeRate = Math.round(ratePerBaseUnitPaise);
  if (safeMilli <= 0 || safeRate <= 0) return 0;
  return Math.round((safeMilli * safeRate) / LOOSE_SCALE);
}

/**
 * Convert a value in a display unit (kg, g, L, ml, pcs) into milli-units of the base unit.
 * - 500 g -> 500 milli-kg (0.500 kg)
 * - 2 kg -> 2000 milli-kg (2.000 kg)
 * - 250 ml -> 250 milli-L (0.250 L)
 * - 2.5 L -> 2500 milli-L (2.500 L)
 */
export function computeSubUnitConversion(
  value: number | string,
  inputUnit: LooseDisplayUnit,
  baseUnit: LooseBaseUnit
): number {
  const num = typeof value === 'string' ? Number(value.trim()) : Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error('Quantity must be a positive number');
  }

  if (baseUnit === 'kg') {
    if (inputUnit === 'g') {
      const rounded = Math.round(num);
      if (Math.abs(num - rounded) > 1e-4) {
        throw new Error('Grams must be a whole number');
      }
      if (rounded <= 0) throw new Error('Quantity must be greater than 0');
      return rounded;
    }
    if (inputUnit === 'kg') return toQtyMilli(num);
    throw new Error(`Unit ${inputUnit} is incompatible with base unit kg`);
  }

  if (baseUnit === 'L') {
    if (inputUnit === 'ml') {
      const rounded = Math.round(num);
      if (Math.abs(num - rounded) > 1e-4) {
        throw new Error('Millilitres must be a whole number');
      }
      if (rounded <= 0) throw new Error('Quantity must be greater than 0');
      return rounded;
    }
    if (inputUnit === 'L') return toQtyMilli(num);
    throw new Error(`Unit ${inputUnit} is incompatible with base unit L`);
  }

  if (inputUnit === 'pcs') {
    return toQtyMilli(num);
  }
  throw new Error(`Unit ${inputUnit} is incompatible with base unit ${baseUnit}`);
}

export interface FormatLooseQtyOptions {
  compact?: boolean;
  subUnitThreshold?: boolean;
}

/**
 * Format milli-units cleanly for tables/invoices (`23.000 kg`, `2.500 L`)
 * or compact badges (`2 kg`, `500 g`, `2.5 L`).
 */
export function formatLooseQty(
  milli: number,
  baseUnit: string,
  opts: FormatLooseQtyOptions = {}
): string {
  const safe = Math.round(Number(milli) || 0);
  if (opts.subUnitThreshold && safe > 0 && safe < LOOSE_SCALE) {
    if (baseUnit === 'kg') return `${safe} g`;
    if (baseUnit === 'L') return `${safe} ml`;
  }
  const dec = safe / LOOSE_SCALE;
  if (opts.compact) {
    const trimmed = Number(dec.toFixed(3)).toString();
    return `${trimmed} ${baseUnit}`;
  }
  return `${dec.toFixed(3)} ${baseUnit}`;
}

export interface ValidateLooseQtyOptions {
  minQtyMilli?: number | null;
  stepMilli?: number | null;
  availableMilli?: number | null;
  allowCustomQty?: boolean;
  baseUnit?: string;
  hubName?: string;
}

export function validateLooseQty(
  qtyMilli: number,
  opts: ValidateLooseQtyOptions = {}
): { valid: boolean; error?: string } {
  const unit = opts.baseUnit || 'kg';
  if (!Number.isFinite(qtyMilli) || !Number.isInteger(qtyMilli) || qtyMilli <= 0) {
    return { valid: false, error: 'Quantity must be greater than 0' };
  }

  const minMilli = opts.minQtyMilli && opts.minQtyMilli > 0 ? opts.minQtyMilli : 1;
  if (qtyMilli < minMilli) {
    return {
      valid: false,
      error: `Minimum order is ${formatLooseQty(minMilli, unit, { compact: true })}`,
    };
  }

  const stepMilli = opts.stepMilli && opts.stepMilli > 1 ? opts.stepMilli : 1;
  if (opts.allowCustomQty === false && stepMilli > 1 && qtyMilli % stepMilli !== 0) {
    return {
      valid: false,
      error: `Quantity must be a multiple of ${formatLooseQty(stepMilli, unit, { compact: true })}`,
    };
  }

  if (opts.availableMilli !== undefined && opts.availableMilli !== null && qtyMilli > opts.availableMilli) {
    const availText = formatLooseQty(Math.max(0, opts.availableMilli), unit, { compact: true });
    const hubSuffix = opts.hubName ? ` at ${opts.hubName}` : '';
    return {
      valid: false,
      error: `Only ${availText} available${hubSuffix}`,
    };
  }

  return { valid: true };
}
