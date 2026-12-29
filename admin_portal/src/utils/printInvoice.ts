function fmtRs(paise: number | undefined | null): string {
  const num = Number(paise ?? 0) / 100;
  return `₹${Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDateTimeIn(raw?: string | null): string {
  if (!raw) return '—';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return raw;
  const datePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${datePart} ${timePart}`;
}

function openPrintWindow(html: string) {
  const win = window.open('', '_blank', 'width=860,height=740');
  if (!win) {
    window.alert('Please allow pop-ups to print the invoice.');
    return;
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

export function printAdminThermal80mm(invoice: any) {
  const items = invoice.items ?? [];
  const rowsHtml = items
    .map(
      (it: any) => `
      <tr>
        <td style="padding:3px 0;vertical-align:top;">
          <div style="font-weight:700;">${it.product_name}</div>
          <div style="font-size:10px;color:#555;">${it.sku || ''} · ${it.qty} ${it.unit_type || ''} × ${fmtRs(it.unit_price_paise)}</div>
        </td>
        <td style="padding:3px 0;text-align:right;vertical-align:top;font-weight:700;">${fmtRs(it.line_total_paise)}</td>
      </tr>`
    )
    .join('');

  const deliveryPaise = Number(invoice.delivery_fee_paise ?? 0);
  const prevDue = Number(invoice.previous_due_paise ?? 0);
  const thisDue = Number(invoice.due_amount_paise ?? 0);
  const totalDueAfter = prevDue + thisDue;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${invoice.invoice_number} — Thermal 80mm</title>
<style>
  @page { size: 80mm auto; margin: 4mm; }
  body { font-family: 'Inter', system-ui, sans-serif; font-size: 11.5px; color: #111; margin: 0; padding: 6px; width: 72mm; }
  .center { text-align: center; }
  .line { border-top: 1px dashed #888; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  .num { font-variant-numeric: tabular-nums; text-align: right; }
</style>
</head>
<body>
  <div class="center">
    <div style="font-size:14px;font-weight:800;">M. I. TRADERS</div>
    <div style="font-size:10px;color:#444;">${invoice.godown_name || 'Wholesale Hub'}</div>
    <div style="font-size:10px;color:#444;">${invoice.fulfillment_type === 'PICKUP' ? 'Self Pickup' : 'Delivery Order'}</div>
  </div>
  <div class="line"></div>
  <div><strong>Invoice:</strong> <span style="font-family:monospace;">${invoice.invoice_number}</span></div>
  <div><strong>Date:</strong> ${fmtDateTimeIn(invoice.created_at)}</div>
  <div><strong>Customer:</strong> ${invoice.customer_name || 'Walk-in'}${invoice.customer_phone ? ` (${invoice.customer_phone})` : ''}</div>
  <div class="line"></div>
  <table>
    <thead>
      <tr style="border-bottom:1px solid #ccc;font-size:10px;">
        <th style="text-align:left;padding-bottom:3px;">Item</th>
        <th style="text-align:right;padding-bottom:3px;">Amount</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <div class="line"></div>
  <table>
    <tr><td>Subtotal</td><td class="num">${fmtRs(invoice.subtotal_paise)}</td></tr>
    <tr>
      <td>Delivery Charge${invoice.delivery_note ? ` (${invoice.delivery_note})` : ''}</td>
      <td class="num">${deliveryPaise > 0 ? fmtRs(deliveryPaise) : 'Free (₹0.00)'}</td>
    </tr>
    <tr style="font-weight:800;font-size:13px;border-top:1px solid #222;">
      <td style="padding-top:4px;">Grand Total</td>
      <td class="num" style="padding-top:4px;">${fmtRs(invoice.total_amount_paise)}</td>
    </tr>
    <tr><td>Paid Now</td><td class="num">${fmtRs(invoice.paid_amount_paise)}</td></tr>
    <tr><td>This Order Due</td><td class="num">${fmtRs(thisDue)}</td></tr>
    <tr style="font-weight:700;"><td>Total Account Due</td><td class="num">${fmtRs(totalDueAfter)}</td></tr>
  </table>
  <div class="line"></div>
  <div class="center" style="font-size:10px;color:#555;">Thank you for your business!</div>
</body>
</html>`;
  openPrintWindow(html);
}

export function printAdminA4Invoice(invoice: any) {
  const items = invoice.items ?? [];
  const rowsHtml = items
    .map(
      (it: any, idx: number) => `
      <tr>
        <td style="padding:8px;border-bottom:1px solid #E8E0D5;">${idx + 1}</td>
        <td style="padding:8px;border-bottom:1px solid #E8E0D5;">
          <div style="font-weight:700;">${it.product_name}</div>
          <div style="font-size:11px;color:#666B75;font-family:monospace;">${it.sku || ''}</div>
        </td>
        <td style="padding:8px;border-bottom:1px solid #E8E0D5;text-align:right;font-variant-numeric:tabular-nums;">${it.qty} ${it.unit_type || ''}</td>
        <td style="padding:8px;border-bottom:1px solid #E8E0D5;text-align:right;font-variant-numeric:tabular-nums;">${fmtRs(it.unit_price_paise)}</td>
        <td style="padding:8px;border-bottom:1px solid #E8E0D5;text-align:right;font-weight:700;font-variant-numeric:tabular-nums;">${fmtRs(it.line_total_paise)}</td>
      </tr>`
    )
    .join('');

  const deliveryPaise = Number(invoice.delivery_fee_paise ?? 0);
  const prevDue = Number(invoice.previous_due_paise ?? 0);
  const thisDue = Number(invoice.due_amount_paise ?? 0);
  const totalDueAfter = prevDue + thisDue;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${invoice.invoice_number} — A4 Invoice</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: 'Inter', system-ui, sans-serif; color: #2C2E35; margin: 0; font-size: 13px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #1A2E40; padding-bottom: 14px; margin-bottom: 18px; }
  table { width: 100%; border-collapse: collapse; }
  th { background: #F3EDE4; color: #1A2E40; font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; padding: 9px 8px; text-align: left; border-bottom: 1px solid #DFD6C8; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .totals { width: 320px; margin-left: auto; margin-top: 18px; border: 1px solid #E8E0D5; border-radius: 10px; padding: 12px 14px; background: #FAF8F5; }
  .totals-row { display: flex; justify-content: space-between; padding: 4px 0; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div style="font-size:20px;font-weight:800;color:#1A2E40;">M. I. TRADERS</div>
      <div style="font-size:12px;color:#666B75;margin-top:3px;">Fulfilling Hub: ${invoice.godown_name || '—'}</div>
      <div style="font-size:12px;color:#666B75;">Fulfillment: ${invoice.fulfillment_type === 'PICKUP' ? 'Customer Pickup' : 'Delivery'}</div>
    </div>
    <div style="text-align:right;">
      <div style="font-size:16px;font-weight:800;font-family:monospace;color:#1A2E40;">${invoice.invoice_number}</div>
      <div style="font-size:12px;color:#666B75;margin-top:3px;">Date: ${fmtDateTimeIn(invoice.created_at)}</div>
      <div style="font-size:12px;color:#5D7260;font-weight:700;margin-top:2px;">Finalized — Locked</div>
    </div>
  </div>

  <div style="margin-bottom:16px;padding:12px 14px;border:1px solid #E8E0D5;border-radius:10px;">
    <div style="font-size:11px;font-weight:700;color:#666B75;text-transform:uppercase;">Billed To</div>
    <div style="font-size:15px;font-weight:800;margin-top:3px;">${invoice.customer_name || 'Walk-in Customer'}</div>
    ${invoice.customer_phone ? `<div style="font-size:12px;color:#666B75;">Phone: ${invoice.customer_phone}</div>` : ''}
    ${invoice.delivery_note ? `<div style="font-size:12px;color:#4B6B88;margin-top:4px;">Delivery Note: ${invoice.delivery_note}</div>` : ''}
    ${invoice.notes ? `<div style="font-size:12px;color:#666B75;margin-top:2px;">Order Note: ${invoice.notes}</div>` : ''}
  </div>

  <table>
    <thead>
      <tr>
        <th style="width:40px;">#</th>
        <th>Product & SKU</th>
        <th class="num">Qty</th>
        <th class="num">Unit Rate</th>
        <th class="num">Line Total</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>

  <div class="totals">
    <div class="totals-row"><span>Subtotal</span><strong style="font-variant-numeric:tabular-nums;">${fmtRs(invoice.subtotal_paise)}</strong></div>
    <div class="totals-row">
      <span>Delivery Charge</span>
      <strong style="font-variant-numeric:tabular-nums;">${deliveryPaise > 0 ? fmtRs(deliveryPaise) : '₹0.00'}</strong>
    </div>
    <div class="totals-row" style="border-top:1px solid #DFD6C8;margin-top:6px;padding-top:8px;font-size:15px;font-weight:800;color:#1A2E40;">
      <span>Grand Total</span>
      <span style="font-variant-numeric:tabular-nums;">${fmtRs(invoice.total_amount_paise)}</span>
    </div>
    <div class="totals-row" style="color:#5D7260;"><span>Paid Now</span><strong style="font-variant-numeric:tabular-nums;">${fmtRs(invoice.paid_amount_paise)}</strong></div>
    <div class="totals-row" style="color:${thisDue > 0 ? '#B44332' : '#666B75'};"><span>This Order Due</span><strong style="font-variant-numeric:tabular-nums;">${fmtRs(thisDue)}</strong></div>
    <div class="totals-row" style="border-top:1px dashed #DFD6C8;margin-top:6px;padding-top:6px;font-weight:700;">
      <span>Total Account Due</span>
      <span style="font-variant-numeric:tabular-nums;">${fmtRs(totalDueAfter)}</span>
    </div>
  </div>
</body>
</html>`;
  openPrintWindow(html);
}
