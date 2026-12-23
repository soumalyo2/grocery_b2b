export function normalizePhone(phone: string): string {
  return phone.replace(/[\s\-()]/g, '').replace(/^\+91/, '').trim();
}

export function isValidPhone(phone: string): boolean {
  const normalized = normalizePhone(phone);
  return /^[6-9]\d{9}$/.test(normalized);
}

export function formatRupees(paise: number): string {
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBaseQty(millis: number, baseUnit: string): string {
  const value = millis / 1000;
  const formatted = Number.isInteger(value)
    ? value.toString()
    : value.toFixed(2).replace(/\.?0+$/, '');
  return `${formatted} ${baseUnit}`;
}

export function formatSalesAndBaseQty(
  qty: number,
  salesUnit: string,
  conversionFactorMillis: number,
  baseUnit: string
): string {
  const baseMillis = Math.round(qty * conversionFactorMillis);
  const plural = qty === 1 ? salesUnit : `${salesUnit}s`;
  return `${qty} ${plural} · ${formatBaseQty(baseMillis, baseUnit)}`;
}

export function formatWeightKg(grams: number): string {
  const kg = grams / 1000;
  return `${kg.toFixed(2).replace(/\.?0+$/, '')} kg`;
}

export function computeRatePerBaseUnitPaise(
  ratePaise: number,
  conversionFactorMillis: number
): number {
  if (conversionFactorMillis <= 0) return ratePaise;
  return Math.round((ratePaise * 1000) / conversionFactorMillis);
}

export function computeDeliveryChargePaise(
  totalWeightGrams: number,
  subtotalPaise: number,
  rule: {
    baseWeightGrams: number;
    baseChargePaise: number;
    additionalSlabGrams: number;
    additionalSlabChargePaise: number;
    minChargePaise: number;
    freeDeliveryThresholdPaise: number | null;
  },
  pincodeExtraPaise = 0
): number {
  if (totalWeightGrams <= 0) return 0;
  if (
    rule.freeDeliveryThresholdPaise !== null &&
    subtotalPaise >= rule.freeDeliveryThresholdPaise
  ) {
    return 0;
  }

  let charge = rule.baseChargePaise;
  if (totalWeightGrams > rule.baseWeightGrams && rule.additionalSlabGrams > 0) {
    const excess = totalWeightGrams - rule.baseWeightGrams;
    const slabs = Math.ceil(excess / rule.additionalSlabGrams);
    charge += slabs * rule.additionalSlabChargePaise;
  }

  charge += pincodeExtraPaise;
  return Math.max(charge, rule.minChargePaise);
}
