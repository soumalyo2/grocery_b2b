import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

function escapeHtml(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildInvoicePdfHtml(inv: any): string {
  const rows = (inv.items || [])
    .map(
      (line: any, idx: number) => `
      <tr>
        <td style="text-align:right;">${idx + 1}</td>
        <td>
          <strong>${escapeHtml(line.productName)}</strong><br/>
          <span style="color:#64748b;font-size:10.5px;">${line.salesQty} ${escapeHtml(line.salesUnit)}</span>
        </td>
        <td style="font-family:monospace;">${escapeHtml(line.sku)}</td>
        <td style="text-align:right;font-family:monospace;">${escapeHtml(line.baseQtyFormatted)} ${escapeHtml(line.baseUnit)}</td>
        <td style="text-align:right;font-family:monospace;">₹${escapeHtml(line.unitPriceInr)}</td>
        <td style="text-align:right;font-family:monospace;"><strong>₹${escapeHtml(line.lineTotalInr)}</strong></td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    body { font-family: Arial, sans-serif; color: #1f2929; margin: 0; padding: 16px; font-size: 12px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; border-bottom: 2px solid #2c4346; padding-bottom: 10px; margin-bottom: 14px; }
    h1 { font-size: 18px; margin: 0 0 3px; color: #1b2b21; }
    .sub { color: #637368; font-size: 11px; }
    .meta { text-align: right; font-size: 11px; }
    .grid { display: flex; gap: 12px; margin-bottom: 12px; }
    .box { flex: 1; border: 1px solid #d9dfd6; border-radius: 6px; padding: 10px; background: #fafaf7; }
    .box-head { font-size: 10px; font-weight: 700; text-transform: uppercase; color: #5b7f67; margin-bottom: 4px; }
    .notice { background: #fdf6e9; border: 1px solid #e8c589; color: #6f4608; padding: 8px 10px; border-radius: 6px; font-size: 11px; margin-bottom: 12px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th { background: #eef2ec; padding: 7px 8px; text-align: left; font-size: 10px; text-transform: uppercase; border-top: 1px solid #cbd5c8; border-bottom: 1px solid #cbd5c8; }
    td { padding: 7px 8px; border-bottom: 1px solid #e6ebe3; vertical-align: top; }
    .tot { width: 250px; margin-left: auto; border: 1px solid #d9dfd6; padding: 10px 12px; border-radius: 6px; background: #fafaf7; }
    .trow { display: flex; justify-content: space-between; margin: 3px 0; font-size: 11.5px; }
    .grand { border-top: 1.5px solid #2c4346; padding-top: 6px; margin-top: 6px; font-weight: 800; font-size: 13.5px; }
    .sigs { display: flex; gap: 40px; margin-top: 34px; }
    .sig { flex: 1; border-top: 1px solid #687373; padding-top: 5px; text-align: center; font-size: 10.5px; color: #4a5555; }
  </style>
</head>
<body>
  <div class="header">
    <div style="display:flex;align-items:center;gap:10px;">
      <div style="width:40px;height:40px;border-radius:20px;background:#5B7F67;border:2.5px solid #E89B2D;color:#FFFFFF;font-weight:800;font-size:15px;display:flex;align-items:center;justify-content:center;">MI</div>
      <div>
        <h1>M. I. TRADERS — OPERATIONAL BILL</h1>
        <div class="sub">Wholesale Grocery Store · Operational Document</div>
      </div>
    </div>
    <div class="meta">
      <div><strong>Doc No:</strong> ${escapeHtml(inv.invoiceReference)}</div>
      <div><strong>Order Ref:</strong> ${escapeHtml(inv.bookingNumber)}</div>
      <div><strong>Date:</strong> ${escapeHtml(new Date(inv.invoiceDate).toLocaleString('en-IN'))}</div>
    </div>
  </div>
  <div class="grid">
    <div class="box">
      <div class="box-head">Supplier / Dispatch Godown</div>
      <strong>${escapeHtml(inv.godownName)}</strong> (${escapeHtml(inv.godownCode)})<br/>
      ${escapeHtml(inv.godownAddress)}
    </div>
    <div class="box">
      <div class="box-head">Buyer / Receiver</div>
      <strong>${escapeHtml(inv.buyerShopName)}</strong> · ${escapeHtml(inv.buyerPhone)}<br/>
      ${escapeHtml(inv.deliveryAddress)}
    </div>
  </div>
  <div class="notice">
    Operational order bill — GST / e-Way Bill is not configured in this demo backend. No GSTIN, HSN, or e-Way Bill numbers are fabricated.
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:28px;text-align:right;">#</th>
        <th>Product Description</th>
        <th style="width:95px;">SKU</th>
        <th style="width:85px;text-align:right;">Qty (Base)</th>
        <th style="width:75px;text-align:right;">Rate</th>
        <th style="width:85px;text-align:right;">Amount</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="tot">
    <div class="trow"><span>Subtotal</span><span>₹${escapeHtml(inv.subtotalInr)}</span></div>
    <div class="trow"><span>Delivery (${escapeHtml(inv.totalWeightKg)} kg)</span><span>₹${escapeHtml(inv.deliveryChargeInr)}</span></div>
    <div class="trow"><span>GST / Statutory Tax</span><span>Not configured</span></div>
    <div class="trow grand"><span>Grand Total</span><span>₹${escapeHtml(inv.totalAmountInr)}</span></div>
  </div>
  <div class="sigs">
    <div class="sig">Receiver Acknowledgment &amp; Stamp</div>
    <div class="sig">Authorized Signatory (${escapeHtml(inv.godownCode)})</div>
  </div>
</body>
</html>`;
}

export async function saveOrPrintInvoicePdf(inv: any): Promise<void> {
  await Print.printAsync({ html: buildInvoicePdfHtml(inv) });
}

export async function downloadInvoicePdf(inv: any): Promise<{ uri: string; shared: boolean }> {
  const { uri } = await Print.printToFileAsync({ html: buildInvoicePdfHtml(inv) });
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: `Save or Share ${inv.invoiceReference}`,
    });
    return { uri, shared: true };
  }
  return { uri, shared: false };
}
