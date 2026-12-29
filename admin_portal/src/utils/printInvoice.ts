import { mapPosInvoiceToEway, openEwayPrintWindow } from '../../../shared/utils/ewayInvoiceHtml';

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

export function printAdminA4Invoice(
  invoice: any,
  options?: { showEwayHeader?: boolean; showPaymentSummary?: boolean; showSignatory?: boolean }
) {
  openEwayPrintWindow(mapPosInvoiceToEway(invoice), options);
}
