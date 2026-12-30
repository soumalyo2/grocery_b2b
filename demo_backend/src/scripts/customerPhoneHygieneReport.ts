/**
 * Read-only Legacy Phone & GSTIN Hygiene Diagnostic Script
 * Lists active vs archived customer counts, invalid Indian mobile numbers,
 * duplicate normalized phones, and invalid GSTINs without modifying any row.
 */
import { getDb } from '../database/db';

function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function runPhoneHygieneReport() {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT u.id, u.name, u.phone, u.role, u.location_id, u.is_active,
             c.customer_code, c.shop_name, c.gstin, COALESCE(c.is_archived, 0) as is_archived
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.role = 'CUSTOMER'
    `)
    .all() as any[];

  const activeCustomers = rows.filter((r) => r.is_active === 1 && r.is_archived === 0).length;
  const archivedCustomers = rows.length - activeCustomers;

  const invalidPhones: any[] = [];
  const invalidGstins: any[] = [];
  const byNormalized = new Map<string, any[]>();

  for (const r of rows) {
    const norm = normalizeIndianPhone(String(r.phone || ''));
    if (!/^[6-9]\d{9}$/.test(norm)) {
      invalidPhones.push({
        id: r.id,
        customerCode: r.customer_code,
        shopName: r.shop_name || r.name,
        rawPhone: r.phone,
        normalized: norm,
        isArchived: r.is_archived === 1 || r.is_active === 0,
      });
    }
    const rawGstin = typeof r.gstin === 'string' ? r.gstin.trim().toUpperCase() : '';
    if (rawGstin && !GSTIN_REGEX.test(rawGstin)) {
      invalidGstins.push({
        id: r.id,
        customerCode: r.customer_code,
        shopName: r.shop_name || r.name,
        gstin: r.gstin,
        isArchived: r.is_archived === 1 || r.is_active === 0,
      });
    }
    const list = byNormalized.get(norm) || [];
    list.push(r);
    byNormalized.set(norm, list);
  }

  const duplicates = Array.from(byNormalized.entries())
    .filter(([, list]) => list.length > 1)
    .map(([phone, list]) => ({
      normalizedPhone: phone,
      count: list.length,
      records: list.map((x) => ({
        id: x.id,
        code: x.customer_code,
        shop: x.shop_name,
        isArchived: x.is_archived === 1 || x.is_active === 0,
      })),
    }));

  console.log(
    JSON.stringify(
      {
        totalCustomers: rows.length,
        activeCustomers,
        archivedCustomers,
        invalidPhones,
        duplicates,
        invalidGstins,
      },
      null,
      2
    )
  );
}

if (require.main === module) {
  runPhoneHygieneReport();
}
