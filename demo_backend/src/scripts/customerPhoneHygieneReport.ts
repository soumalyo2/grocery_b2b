/**
 * Read-only Legacy Phone Hygiene Diagnostic Script
 * Lists invalid Indian mobile numbers and duplicate normalized phones without modifying any row.
 */
import { getDb } from '../database/db';

function normalizeIndianPhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function runPhoneHygieneReport() {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT u.id, u.name, u.phone, u.role, u.location_id, c.customer_code, c.shop_name
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.role = 'CUSTOMER'
    `)
    .all() as any[];

  const invalidPhones: any[] = [];
  const byNormalized = new Map<string, any[]>();

  for (const r of rows) {
    const norm = normalizeIndianPhone(String(r.phone || ''));
    if (!/^[6-9]\d{9}$/.test(norm)) {
      invalidPhones.push({ id: r.id, customerCode: r.customer_code, shopName: r.shop_name || r.name, rawPhone: r.phone, normalized: norm });
    }
    const list = byNormalized.get(norm) || [];
    list.push(r);
    byNormalized.set(norm, list);
  }

  const duplicates = Array.from(byNormalized.entries())
    .filter(([, list]) => list.length > 1)
    .map(([phone, list]) => ({ normalizedPhone: phone, count: list.length, records: list.map((x) => ({ id: x.id, code: x.customer_code, shop: x.shop_name })) }));

  console.log(JSON.stringify({ totalCustomers: rows.length, invalidPhones, duplicates }, null, 2));
}

if (require.main === module) {
  runPhoneHygieneReport();
}
