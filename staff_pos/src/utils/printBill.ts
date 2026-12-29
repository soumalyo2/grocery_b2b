import { mapPosInvoiceToEway, openEwayPrintWindow } from '../../../shared/utils/ewayInvoiceHtml';
export { printDueReceipt, type PrintableDueReceipt } from '../../../shared/utils/posPrint';

export function printPosInvoice(
  invoice: any,
  options?: { showEwayHeader?: boolean; showPaymentSummary?: boolean; showSignatory?: boolean }
): void {
  openEwayPrintWindow(mapPosInvoiceToEway(invoice), options);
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
