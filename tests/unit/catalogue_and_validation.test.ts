import { describe, expect, it } from 'vitest';
import { DEMO_CATEGORIES, DEMO_PRODUCTS } from '../../shared/constants/catalogue';
import { DEMO_LOCATIONS } from '../../shared/constants/locations';
import {
  computeDeliveryChargePaise,
  computeRatePerBaseUnitPaise,
  formatRupees,
  formatSalesAndBaseQty,
  isValidPhone,
} from '../../shared/validation';

describe('61-Product Catalogue & Godown Seed Integrity', () => {
  it('defines exactly 3 fixed godowns', () => {
    expect(DEMO_LOCATIONS).toHaveLength(3);
    expect(DEMO_LOCATIONS.map((l) => l.name)).toEqual([
      'Kolkata Central',
      'Howrah Hub',
      'North 24 Parganas',
    ]);
  });

  it('defines 5 categories and all 61 exact products with expected counts', () => {
    expect(DEMO_CATEGORIES).toHaveLength(5);
    expect(DEMO_PRODUCTS).toHaveLength(61);

    const counts = new Map<string, number>();
    for (const p of DEMO_PRODUCTS) {
      counts.set(p.categoryId, (counts.get(p.categoryId) || 0) + 1);
    }

    expect(counts.get('cat_pulses')).toBe(11);
    expect(counts.get('cat_miniket_rice')).toBe(17);
    expect(counts.get('cat_edible_oils')).toBe(5);
    expect(counts.get('cat_staples')).toBe(16);
    expect(counts.get('cat_basmati_kamini')).toBe(12);
  });

  it('preserves the two duplicate Maida entries separately', () => {
    const maidas = DEMO_PRODUCTS.filter((p) => p.name === 'Maida');
    expect(maidas).toHaveLength(2);
    expect(maidas[0].id).not.toBe(maidas[1].id);
    expect(maidas[0].sku).not.toBe(maidas[1].sku);
  });
});

describe('Configurable Units, Rate & Delivery Charge Helpers', () => {
  it('formats sales unit and base unit equivalent together', () => {
    expect(formatSalesAndBaseQty(25, 'Sack', 10000, 'kg')).toBe('25 Sacks · 250 kg');
    expect(formatSalesAndBaseQty(1, 'Pouch', 1000, 'L')).toBe('1 Pouch · 1 L');
  });

  it('computes rate per base unit from conversion factor', () => {
    // ₹1,150/sack (115000 paise) for 10 kg = ₹115/kg (11500 paise)
    expect(computeRatePerBaseUnitPaise(115000, 10000)).toBe(11500);
  });

  it('computes weight-slab delivery charges and free-delivery threshold', () => {
    const rule = {
      baseWeightGrams: 100000, // 100kg
      baseChargePaise: 15000, // ₹150
      additionalSlabGrams: 50000, // 50kg
      additionalSlabChargePaise: 4000, // ₹40
      minChargePaise: 12000,
      freeDeliveryThresholdPaise: 5000000, // ₹50,000
    };
    // 180 kg -> 100kg base (₹150) + 2 slabs (₹80) = ₹230 (23000 paise)
    expect(computeDeliveryChargePaise(180000, 1000000, rule, 0)).toBe(23000);
    // Above free threshold -> ₹0
    expect(computeDeliveryChargePaise(180000, 5000000, rule, 0)).toBe(0);
  });

  it('validates phone and formats rupees', () => {
    expect(formatRupees(115000)).toBe('₹1,150.00');
    expect(isValidPhone('9830012345')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);
  });
});
