import type { BaseUnit } from '../types';

export interface SeedCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface SeedProduct {
  id: string;
  sku: string;
  name: string;
  variety: string | null;
  categoryId: string;
  baseUnit: BaseUnit;
  defaultSalesUnit: string;
  defaultConversionFactorMillis: number;
  defaultRatePaise: number;
  defaultMinOrderQty: number;
  defaultShippingWeightGrams: number;
  defaultStockQty: number;
  lowStockThreshold: number;
  description: string;
  imageKey: string;
}

export const DEMO_CATEGORIES: SeedCategory[] = [
  { id: 'cat_pulses', name: 'Pulses & Dal', slug: 'pulses-dal', sortOrder: 1 },
  {
    id: 'cat_miniket_rice',
    name: 'Miniket, Jeerakati, Ratna & Banskati Rice',
    slug: 'miniket-jeerakati-ratna-banskati-rice',
    sortOrder: 2,
  },
  { id: 'cat_edible_oils', name: 'Edible Oils', slug: 'edible-oils', sortOrder: 3 },
  {
    id: 'cat_staples',
    name: 'Potato, Onion, Atta, Maida, Sugar, Salt & Suji',
    slug: 'potato-onion-atta-maida-sugar-salt-suji',
    sortOrder: 4,
  },
  {
    id: 'cat_basmati_kamini',
    name: 'Basmati XXXL & Kamini Rice',
    slug: 'basmati-xxxl-kamini-rice',
    sortOrder: 5,
  },
  { id: 'cat_loose', name: 'Loose', slug: 'loose', sortOrder: 6 },
];

export const LOOSE_CATEGORY_ID = 'cat_loose';

export const LOOSE_UNIT_PRESETS = {
  kg: [
    { label: '250g', qtyMilli: 250, displayUnit: 'g' as const },
    { label: '500g', qtyMilli: 500, displayUnit: 'g' as const },
    { label: '1kg', qtyMilli: 1000, displayUnit: 'kg' as const },
    { label: '2kg', qtyMilli: 2000, displayUnit: 'kg' as const },
    { label: '5kg', qtyMilli: 5000, displayUnit: 'kg' as const },
  ],
  L: [
    { label: '250ml', qtyMilli: 250, displayUnit: 'ml' as const },
    { label: '500ml', qtyMilli: 500, displayUnit: 'ml' as const },
    { label: '1L', qtyMilli: 1000, displayUnit: 'L' as const },
    { label: '2L', qtyMilli: 2000, displayUnit: 'L' as const },
    { label: '5L', qtyMilli: 5000, displayUnit: 'L' as const },
  ],
  pcs: [
    { label: '1', qtyMilli: 1000, displayUnit: 'pcs' as const },
    { label: '2', qtyMilli: 2000, displayUnit: 'pcs' as const },
    { label: '5', qtyMilli: 5000, displayUnit: 'pcs' as const },
    { label: '10', qtyMilli: 10000, displayUnit: 'pcs' as const },
  ],
} as const;

export const LOOSE_ADJUSTMENT_REASONS = [
  'Loose Weighing Loss / Spillage',
  'Restock / Purchase Receipt',
  'Damaged / Spoiled',
  'Physical Count Reconciliation',
] as const;

function makePulse(id: string, sku: string, name: string, ratePerKgRupees: number, variety: string | null = null): SeedProduct {
  return {
    id,
    sku,
    name,
    variety,
    categoryId: 'cat_pulses',
    baseUnit: 'kg',
    defaultSalesUnit: 'Bag',
    defaultConversionFactorMillis: 25000, // 25 kg per Bag
    defaultRatePaise: ratePerKgRupees * 25 * 100,
    defaultMinOrderQty: 1,
    defaultShippingWeightGrams: 25300,
    defaultStockQty: 120,
    lowStockThreshold: 15,
    description: `Demo B2B wholesale listing for ${name} (25 kg Bag). Fictional demo pricing.`,
    imageKey: 'pulses',
  };
}

function makeRice(
  id: string,
  sku: string,
  name: string,
  categoryId: 'cat_miniket_rice' | 'cat_basmati_kamini',
  ratePerKgRupees: number,
  sackKg = 26,
  imageKey = 'rice_miniket'
): SeedProduct {
  return {
    id,
    sku,
    name,
    variety: categoryId === 'cat_basmati_kamini' ? 'Aromatic / Long Grain' : 'Parboiled / Daily',
    categoryId,
    baseUnit: 'kg',
    defaultSalesUnit: 'Sack',
    defaultConversionFactorMillis: sackKg * 1000,
    defaultRatePaise: ratePerKgRupees * sackKg * 100,
    defaultMinOrderQty: 1,
    defaultShippingWeightGrams: sackKg * 1000 + 250,
    defaultStockQty: 160,
    lowStockThreshold: 20,
    description: `Demo B2B wholesale listing for ${name} (${sackKg} kg Sack). Fictional demo pricing.`,
    imageKey,
  };
}

function makeOil(
  id: string,
  sku: string,
  name: string,
  salesUnit: string,
  litresPerUnit: number,
  ratePerLitreRupees: number
): SeedProduct {
  return {
    id,
    sku,
    name,
    variety: salesUnit === 'Tin' ? 'Bulk Tin' : 'Retail Pouch',
    categoryId: 'cat_edible_oils',
    baseUnit: 'L',
    defaultSalesUnit: salesUnit,
    defaultConversionFactorMillis: litresPerUnit * 1000,
    defaultRatePaise: ratePerLitreRupees * litresPerUnit * 100,
    defaultMinOrderQty: salesUnit === 'Pouch' ? 5 : 1,
    defaultShippingWeightGrams: Math.round(litresPerUnit * 920) + 150,
    defaultStockQty: salesUnit === 'Pouch' ? 400 : 100,
    lowStockThreshold: salesUnit === 'Pouch' ? 40 : 12,
    description: `Demo B2B wholesale listing for ${name} (${litresPerUnit} L ${salesUnit}). Fictional demo pricing.`,
    imageKey: 'oil',
  };
}

function makeStaple(
  id: string,
  sku: string,
  name: string,
  salesUnit: string,
  kgPerUnit: number,
  ratePerKgRupees: number,
  variety: string | null = null
): SeedProduct {
  return {
    id,
    sku,
    name,
    variety,
    categoryId: 'cat_staples',
    baseUnit: 'kg',
    defaultSalesUnit: salesUnit,
    defaultConversionFactorMillis: kgPerUnit * 1000,
    defaultRatePaise: ratePerKgRupees * kgPerUnit * 100,
    defaultMinOrderQty: 1,
    defaultShippingWeightGrams: kgPerUnit * 1000 + 200,
    defaultStockQty: 150,
    lowStockThreshold: 18,
    description: `Demo B2B wholesale listing for ${name} (${kgPerUnit} kg ${salesUnit}). Fictional demo pricing.`,
    imageKey: 'staples',
  };
}

export const DEMO_PRODUCTS: SeedProduct[] = [
  // Category 1: Pulses & Dal — 11 products
  makePulse('prod_001', 'PUL-001', 'Big Masoor (Kamal)', 112, 'Kamal'),
  makePulse('prod_002', 'PUL-002', 'Small Masoor (Pakiza)', 118, 'Pakiza'),
  makePulse('prod_003', 'PUL-003', 'Small Masoor (Red Diamond)', 120, 'Red Diamond'),
  makePulse('prod_004', 'PUL-004', 'Small Masoor (Lal Pari)', 116, 'Lal Pari'),
  makePulse('prod_005', 'PUL-005', 'Chana Dal', 92),
  makePulse('prod_006', 'PUL-006', 'Chana Gota (Paras)', 88, 'Paras'),
  makePulse('prod_007', 'PUL-007', 'Mung Dal', 124),
  makePulse('prod_008', 'PUL-008', 'Matar (Deepak)', 78, 'Deepak'),
  makePulse('prod_009', 'PUL-009', 'Kabuli Chana', 146),
  makePulse('prod_010', 'PUL-010', 'Rahar Dal', 142),
  makePulse('prod_011', 'PUL-011', 'Gota Mung', 118),

  // Category 2: Miniket, Jeerakati, Ratna & Banskati Rice — 17 products
  makeRice('prod_012', 'RICE-M01', 'Lalbaba Miniket', 'cat_miniket_rice', 64, 26),
  makeRice('prod_013', 'RICE-M02', 'Laxmi Miniket', 'cat_miniket_rice', 62, 26),
  makeRice('prod_014', 'RICE-M03', 'Maharani Miniket', 'cat_miniket_rice', 65, 26),
  makeRice('prod_015', 'RICE-M04', 'Lion Miniket', 'cat_miniket_rice', 63, 26),
  makeRice('prod_016', 'RICE-M05', 'Champion Miniket', 'cat_miniket_rice', 61, 26),
  makeRice('prod_017', 'RICE-M06', 'Asha Miniket', 'cat_miniket_rice', 60, 26),
  makeRice('prod_018', 'RICE-M07', 'Chappan Miniket', 'cat_miniket_rice', 59, 26),
  makeRice('prod_019', 'RICE-M08', 'Abhi Dudheshwar MK', 'cat_miniket_rice', 68, 26),
  makeRice('prod_020', 'RICE-J01', 'Classic Jeerakati', 'cat_miniket_rice', 64, 26),
  makeRice('prod_021', 'RICE-J02', 'Dulhan Desi Jeerakati', 'cat_miniket_rice', 66, 26),
  makeRice('prod_022', 'RICE-J03', 'Sonar Bangla Desi J.K', 'cat_miniket_rice', 65, 26),
  makeRice('prod_023', 'RICE-J04', 'Raj Bhog Desi J.K', 'cat_miniket_rice', 67, 26),
  makeRice('prod_024', 'RICE-J05', 'Banga Bhumi Desi J.K', 'cat_miniket_rice', 63, 26),
  makeRice('prod_025', 'RICE-R01', 'Double Horse Ratna', 'cat_miniket_rice', 51, 26),
  makeRice('prod_026', 'RICE-M09', 'White Miniket', 'cat_miniket_rice', 58, 26),
  makeRice('prod_027', 'RICE-B01', 'Angoor Banskati', 'cat_miniket_rice', 74, 26),
  makeRice('prod_028', 'RICE-B02', 'Abhi Desi Banskati', 'cat_miniket_rice', 76, 26),

  // Category 3: Edible Oils — 5 products
  makeOil('prod_029', 'OIL-001', 'Fortune Mustard', 'Pouch', 1, 160),
  makeOil('prod_030', 'OIL-002', 'Fortune Refine', 'Pouch', 1, 138),
  makeOil('prod_031', 'OIL-003', 'Refine Loose', 'Tin', 15, 126),
  makeOil('prod_032', 'OIL-004', 'Rice Oil Loose', 'Tin', 15, 134),
  makeOil('prod_033', 'OIL-005', 'Sarson Loose Pure', 'Tin', 15, 152),

  // Category 4: Potato, Onion, Atta, Maida, Sugar, Salt & Suji — 16 products
  // (Preserving duplicate Maida entries separately!)
  makeStaple('prod_034', 'STP-001', 'Potato (J)', 'Sack', 50, 26, 'Jyoti'),
  makeStaple('prod_035', 'STP-002', 'Potato (H)', 'Sack', 50, 29, 'Himalini'),
  makeStaple('prod_036', 'STP-003', 'Onion Fresh', 'Sack', 40, 38, 'Fresh'),
  makeStaple('prod_037', 'STP-004', 'Onion Old', 'Sack', 40, 42, 'Old Cured'),
  makeStaple('prod_038', 'STP-005', 'Fine Atta', 'Bag', 25, 42),
  makeStaple('prod_039', 'STP-006', 'Atta', 'Bag', 25, 39),
  makeStaple('prod_040', 'STP-007', 'Fortune Atta', 'Bag', 25, 45, 'Fortune'),
  makeStaple('prod_041', 'STP-008', 'Ind Atta', 'Bag', 25, 40, 'Ind'),
  makeStaple('prod_042', 'STP-009', 'Maida', 'Bag', 25, 42, 'Standard Grade'),
  makeStaple('prod_043', 'STP-010', 'Maida', 'Bag', 50, 41, 'Bakery Bulk Grade (Separate Record)'),
  makeStaple('prod_044', 'STP-011', 'Sugar (M)', 'Sack', 50, 46, 'M-30'),
  makeStaple('prod_045', 'STP-012', 'Sugar DCM (M)', 'Sack', 50, 47, 'DCM M-30'),
  makeStaple('prod_046', 'STP-013', 'Sugar (L)', 'Sack', 50, 48, 'L-30'),
  makeStaple('prod_047', 'STP-014', 'Tata Salt', 'Bag', 25, 24, 'Tata'),
  makeStaple('prod_048', 'STP-015', 'Purity Salt', 'Bag', 25, 19, 'Purity'),
  makeStaple('prod_049', 'STP-016', 'Suji', 'Bag', 25, 48),

  // Category 5: Basmati XXXL & Kamini Rice — 12 products
  makeRice('prod_050', 'BAS-001', 'Haryana No.1 XXXL', 'cat_basmati_kamini', 124, 25, 'rice_basmati'),
  makeRice('prod_051', 'BAS-002', 'Zaika XXXL', 'cat_basmati_kamini', 128, 25, 'rice_basmati'),
  makeRice('prod_052', 'BAS-003', 'Hari Patti Royal XXXL', 'cat_basmati_kamini', 132, 25, 'rice_basmati'),
  makeRice('prod_053', 'BAS-004', 'Wagah Supreme XXXL', 'cat_basmati_kamini', 136, 25, 'rice_basmati'),
  makeRice('prod_054', 'BAS-005', 'Satbhog XXXL', 'cat_basmati_kamini', 126, 25, 'rice_basmati'),
  makeRice('prod_055', 'BAS-006', 'Akhnoor Royal XXXL', 'cat_basmati_kamini', 134, 25, 'rice_basmati'),
  makeRice('prod_056', 'BAS-007', 'Akhnoor Premium XXXL', 'cat_basmati_kamini', 138, 25, 'rice_basmati'),
  makeRice('prod_057', 'KAM-001', 'Apple Kamini Rice', 'cat_basmati_kamini', 112, 25, 'rice_basmati'),
  makeRice('prod_058', 'KAM-002', 'Sun Kamini Rice', 'cat_basmati_kamini', 114, 25, 'rice_basmati'),
  makeRice('prod_059', 'KAM-003', 'Five Star Kamini Rice', 'cat_basmati_kamini', 118, 25, 'rice_basmati'),
  makeRice('prod_060', 'KAM-004', 'Sun Kamini Rice Two', 'cat_basmati_kamini', 115, 25, 'rice_basmati'),
  makeRice('prod_061', 'KAM-005', 'South India Kamini Rice', 'cat_basmati_kamini', 110, 25, 'rice_basmati'),
];
