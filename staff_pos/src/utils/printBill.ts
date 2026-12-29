import { formatPaise, type InvoiceRecord } from '../services/api';
export { printDueReceipt, type PrintableDueReceipt } from '../../../shared/utils/posPrint';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function printPosInvoice(invoice: InvoiceRecord): void {
  const win = window.open('', '_blank', 'width=820,height=920');
  if (!win) return;

  const itemsHtml = (invoice.items ?? [])
    .map(
      (it, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${esc(it.product_name)}</strong><br/><span class="muted">${esc(it.sku)}</span></td>
        <td>${esc(it.unit_type)}</td>
        <td class="num">${esc(it.qty)} (${esc(it.qty_in_base_unit)} base)</td>
        <td class="num">${formatPaise(it.unit_price_paise)}</td>
        <td class="num">${formatPaise(it.line_total_paise)}</td>
      </tr>`
    )
    .join('');

  const paymentsHtml = (invoice.payments ?? []).length
    ? (invoice.payments ?? [])
        .map(
          (p) => `
        <div class="row">
          <span>${esc(p.payment_mode)}${p.is_due_collection ? ' (Installment)' : ''}${
            p.reference_no ? ` · Ref: ${esc(p.reference_no)}` : ''
          }</span>
          <strong>${formatPaise(p.amount_paise)}</strong>
        </div>`
        )
        .join('')
    : '<div class="muted">No upfront payment recorded (Full Due)</div>';

  const updatedTotalDue = (invoice.previous_due_paise ?? 0) + (invoice.due_amount_paise ?? 0);

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(invoice.invoice_number)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: 'JetBrains Mono', monospace; color: #1B2B21; font-size: 12px; margin: 0; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #1B2B21; padding-bottom: 10px; margin-bottom: 12px; }
    .title { font-size: 18px; font-weight: 700; }
    .muted { color: #5C6D62; font-size: 11px; }
    .box { border: 1px solid #DCE3D7; border-radius: 6px; padding: 10px; margin-bottom: 12px; background: #F7F9F5; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 12px; }
    th, td { border-bottom: 1px solid #DCE3D7; padding: 7px 6px; text-align: left; }
    th { background: #E3E9DF; font-size: 11px; text-transform: uppercase; }
    .num { text-align: right; font-variant-numeric: tabular-nums; }
    .row { display: flex; justify-content: space-between; padding: 3px 0; font-variant-numeric: tabular-nums; }
    .total { font-size: 14px; font-weight: 700; border-top: 1px solid #1B2B21; margin-top: 6px; padding-top: 6px; }
    .due { color: #B85248; font-weight: 700; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <div class="title">COUNTER BILL / OPERATIONAL INVOICE</div>
      <div>${esc(invoice.branch_name || 'Branch POS')} · Godown: ${esc(invoice.godown_name || invoice.godown_id)}</div>
    </div>
    <div class="num">
      <div><strong>${esc(invoice.invoice_number)}</strong></div>
      <div class="muted">${esc(invoice.order_type)} · LOCKED</div>
      <div class="muted">${esc(invoice.created_at)}</div>
    </div>
  </div>

  <div class="box">
    <div><strong>Customer:</strong> ${esc(invoice.customer_name || invoice.customer_id)} (${esc(invoice.customer_phone || '')})</div>
  </div>

  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Item / SKU</th>
        <th>Unit</th>
        <th class="num">Qty</th>
        <th class="num">Rate</th>
        <th class="num">Total</th>
      </tr>
    </thead>
    <tbody>${itemsHtml}</tbody>
  </table>

  <div class="box">
    <div class="row"><span>Subtotal</span><span>${formatPaise(invoice.subtotal_paise)}</span></div>
    <div class="row"><span>Type</span><span>${invoice.fulfillment_type === 'DELIVERY' ? 'Delivery' : invoice.fulfillment_type === 'PICKUP' ? 'Pickup' : 'Walk-In'}</span></div>
    ${invoice.delivery_note ? `<div class="row"><span>Delivery Note</span><span>${invoice.delivery_note}</span></div>` : ''}
    ${(invoice.fulfillment_type === 'DELIVERY' || invoice.delivery_fee_paise > 0) ? `<div class="row"><span>Delivery Charge</span><span>${invoice.delivery_fee_paise > 0 ? formatPaise(invoice.delivery_fee_paise) : 'Free (₹0.00)'}</span></div>` : ''}
    ${invoice.is_tax_enabled ? `<div class="row"><span>Tax (GST)</span><span>${formatPaise(invoice.tax_amount_paise)}</span></div>` : ''}
    <div class="row total"><span>Current Bill Total</span><span>${formatPaise(invoice.total_amount_paise)}</span></div>
  </div>

  <div class="box">
    <div style="font-weight:700;margin-bottom:4px;">Split Payment Breakdown</div>
    ${paymentsHtml}
    <div class="row total"><span>Paid Now</span><span>${formatPaise(invoice.paid_amount_paise)}</span></div>
    <div class="row"><span>Previous Due (Before Bill)</span><span>${formatPaise(invoice.previous_due_paise)}</span></div>
    <div class="row due"><span>Remaining Due (This Bill)</span><span>${formatPaise(invoice.due_amount_paise)}</span></div>
    <div class="row due"><span>Updated Total Customer Due</span><span>${formatPaise(updatedTotalDue)}</span></div>
  </div>

  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}

export function printThermalBill(invoice: any): void {
  printPosInvoice(invoice);
}

export function printDueReceiptV2(receipt: any, layout: '80mm' | 'a4' = '80mm'): void {
  const win = window.open('', '_blank', layout === '80mm' ? 'width=380,height=640' : 'width=840,height=720');
  if (!win) return;
  const fmt = (p: number) => `₹${(Number(p || 0) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const dt = new Date((receipt.created_at || '').includes('T') ? receipt.created_at : `${String(receipt.created_at || '').replace(' ', 'T')}Z`);
  const dtStr = Number.isNaN(dt.getTime())
    ? receipt.created_at
    : new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true }).format(dt);

  const allocHtml = (receipt.allocations || [])
    .map((a: any) => `<tr><td>${a.ref_no}</td><td style="text-align:right">${fmt(a.applied_amount_paise)}</td></tr>`)
    .join('');
  const payHtml = (receipt.payments || [])
    .map((p: any) => `<div>${p.payment_mode}${p.reference_no ? ` (${p.reference_no})` : ''}: <strong>${fmt(p.amount_paise)}</strong></div>`)
    .join('');

  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Receipt ${receipt.receipt_no}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: ${layout === '80mm' ? '12px' : '28px'}; max-width: ${layout === '80mm' ? '300px' : '720px'}; margin: auto; color: #1A2E40; font-size: 12.5px; }
    h2 { margin: 0 0 2px; font-size: ${layout === '80mm' ? '15px' : '19px'}; }
    hr { border: none; border-top: 1px dashed #999; margin: 10px 0; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0; }
    td { padding: 4px 0; }
    .row { display: flex; justify-content: space-between; margin: 3px 0; }
  </style>
</head>
<body>
  <h2>M. I. Traders — Due Payment Receipt</h2>
  <div>${receipt.godown_name} (${receipt.godown_code})</div>
  <div><strong>Receipt:</strong> ${receipt.receipt_no}</div>
  <div><strong>Date:</strong> ${dtStr}</div>
  <hr />
  <div><strong>Customer:</strong> ${receipt.shopName} (${receipt.customer_code || ''})</div>
  <div><strong>Phone:</strong> ${receipt.customer_phone || ''}</div>
  <hr />
  <div><strong>Applied To:</strong></div>
  <table><tbody>${allocHtml}</tbody></table>
  <hr />
  <div><strong>Payment Modes:</strong></div>
  ${payHtml}
  <hr />
  <div class="row"><span>Previous Account Due:</span><strong>${fmt(receipt.previous_due_paise)}</strong></div>
  <div class="row"><span>Paid Now:</span><strong>${fmt(receipt.total_amount_paise)}</strong></div>
  <div class="row"><span>Remaining Account Due:</span><strong>${fmt(receipt.remaining_due_paise)}</strong></div>
  <hr />
  <div style="font-size:11px;color:#555">Collected By: ${receipt.collected_by_name}</div>
  <script>window.print();</script>
</body>
</html>`);
  win.document.close();
}
