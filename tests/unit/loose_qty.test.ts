import { describe, expect, it } from 'vitest';
import {
  computeLineTotalPaise,
  computeSubUnitConversion,
  formatLooseQty,
  fromQtyMilli,
  toQtyMilli,
  validateLooseQty,
} from '../../shared/utils/looseQty';

describe('shared/utils/looseQty', () => {
  it('computes exact integer paise for 2.5 L at ₹140.00/L', () => {
    const qtyMilli = toQtyMilli(2.5);
    expect(qtyMilli).toBe(2500);
    expect(fromQtyMilli(qtyMilli)).toBe(2.5);
    expect(computeLineTotalPaise(qtyMilli, 14000)).toBe(35000);
  });

  it('computes exact integer paise for 0.333 kg at ₹112.00/kg without float drift', () => {
    const qtyMilli = toQtyMilli(0.333);
    expect(qtyMilli).toBe(333);
    expect(computeLineTotalPaise(qtyMilli, 11200)).toBe(3730);
  });

  it('converts sub-units kg <-> g and L <-> ml accurately', () => {
    expect(computeSubUnitConversion(500, 'g', 'kg')).toBe(500);
    expect(fromQtyMilli(500)).toBe(0.5);
    expect(computeSubUnitConversion(250, 'ml', 'L')).toBe(250);
    expect(fromQtyMilli(250)).toBe(0.25);
    expect(computeSubUnitConversion(2.5, 'L', 'L')).toBe(2500);
  });

  it('formats compact and table quantities cleanly', () => {
    expect(formatLooseQty(23000, 'kg')).toBe('23.000 kg');
    expect(formatLooseQty(2500, 'L', { compact: true })).toBe('2.5 L');
    expect(formatLooseQty(500, 'kg', { compact: true, subUnitThreshold: true })).toBe('500 g');
  });

  it('rejects zero, negative, >3 decimals, below minQty, and >available', () => {
    expect(() => toQtyMilli(0)).toThrow();
    expect(() => toQtyMilli(-1.5)).toThrow();
    expect(() => toQtyMilli(1.2345)).toThrow();

    expect(
      validateLooseQty(100, { minQtyMilli: 250, availableMilli: 5000, baseUnit: 'kg' }).valid
    ).toBe(false);

    const over = validateLooseQty(6000, {
      minQtyMilli: 250,
      availableMilli: 5000,
      baseUnit: 'L',
      hubName: 'Howrah Hub',
    });
    expect(over.valid).toBe(false);
    expect(over.error).toContain('Only 5 L available at Howrah Hub');
  });
});
