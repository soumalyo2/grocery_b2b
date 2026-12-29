import type { OperationalInvoiceDto } from '../types';
import { mapBookingBillToEway, openEwayPrintWindow } from './ewayInvoiceHtml';

function escapeHtml(value: string | null | undefined): string {
  if (!value) return '';
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInr(amountStr: string): string {
  const num = Number(amountStr);
  if (!Number.isFinite(num)) return `₹${amountStr}`;
  return `₹${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num)}`;
}

function formatDateEnIn(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function buildKotTicketHtml(invoice: OperationalInvoiceDto): string {
  const d = new Date(invoice.invoiceDate);
  const ymd = Number.isNaN(d.getTime())
    ? '20261218'
    : `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const orderSuffix = invoice.bookingNumber.split('-').pop() || '001';
  const kotNumber = `KOT-${ymd}-${orderSuffix}`;
  const dateFormatted = formatDateEnIn(invoice.invoiceDate);
  const slaTag =
    invoice.bookingStatus === 'PENDING' || invoice.bookingStatus === 'ACCEPTED' || invoice.bookingStatus === 'PREPARING'
      ? 'URGENT SLA'
      : invoice.bookingStatus;
  const totalUnits = invoice.items.reduce((sum, item) => sum + item.salesQty, 0);

  const itemBlocks = invoice.items
    .map((item, idx) => {
      const qtyStr = `${String(item.salesQty).padStart(2, '0')}x`;
      const rackCode = `${String.fromCharCode(65 + (idx % 4))}-${String(idx + 1).padStart(2, '0')}`;
      return `
        <div class="item-block">
          <div class="item-top">
            <span class="chk">[ ] ${escapeHtml(qtyStr)}</span>
            <span class="item-name">${escapeHtml(item.productName)} (${escapeHtml(item.salesUnit)})</span>
            <span class="rack">${rackCode}</span>
          </div>
          <div class="item-meta">         SKU: ${escapeHtml(item.sku)}</div>
          <div class="item-meta">         BASE: ${escapeHtml(item.baseQtyFormatted)} ${escapeHtml(item.baseUnit)}</div>
        </div>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(kotNumber)}</title>
  <style>
    @page { size: 80mm auto; margin: 4mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'JetBrains Mono', 'Consolas', 'Courier New', monospace;
      color: #111827;
      margin: 0 auto;
      padding: 10px;
      max-width: 340px;
      font-size: 11.5px;
      line-height: 1.4;
      background: #ffffff;
    }
    .sep-double { border-top: 2px dashed #111827; margin: 6px 0; }
    .sep-single { border-top: 1px dashed #374151; margin: 6px 0; }
    .center { text-align: center; }
    .hub-title { font-size: 13px; font-weight: 800; letter-spacing: 0.04em; }
    .hub-sub { font-size: 11px; font-weight: 600; }
    .kv-row { display: flex; justify-content: space-between; gap: 6px; }
    .cols-head { display: flex; justify-content: space-between; font-weight: 800; font-size: 11px; }
    .item-block { margin: 7px 0; }
    .item-top { display: flex; align-items: flex-start; gap: 6px; font-weight: 700; }
    .chk { white-space: nowrap; }
    .item-name { flex: 1; }
    .rack { white-space: nowrap; font-weight: 800; }
    .item-meta { white-space: pre-wrap; font-size: 10.5px; color: #374151; }
    .totals { font-weight: 800; font-size: 11px; }
    .note { margin-top: 4px; font-size: 11px; font-style: italic; }
    .sign { margin-top: 8px; font-size: 11px; line-height: 1.8; }
  </style>
</head>
<body>
  <div class="sep-double"></div>
  <div class="center">
    <div class="hub-title">${escapeHtml(invoice.godownCode)} PICK TICKET</div>
    <div class="hub-sub">Warehouse: ${escapeHtml(invoice.godownName)}</div>
  </div>
  <div class="sep-single"></div>
  <div class="kv-row"><span>KOT #:   ${escapeHtml(kotNumber)}</span><span>[${escapeHtml(slaTag)}]</span></div>
  <div class="kv-row"><span>Order #: ${escapeHtml(invoice.bookingNumber)}</span><span>Type: B2B</span></div>
  <div>Time:    ${escapeHtml(dateFormatted)}</div>
  <div>Slot:    ${escapeHtml(invoice.deliverySlotLabel || 'Standard Hub Dispatch')}</div>
  <div>Buyer:   ${escapeHtml(invoice.buyerShopName || invoice.buyerName)}</div>
  <div class="sep-single"></div>
  <div class="cols-head"><span>QTY  ITEM / SKU &amp; PACK</span><span>RACK</span></div>
  <div class="sep-single"></div>
  ${itemBlocks}
  <div class="sep-single"></div>
  <div class="totals">TOTAL ITEMS: ${invoice.items.length} SKUs | TOTAL UNITS: ${totalUnits}</div>
  ${invoice.notes ? `<div class="note">NOTE: "${escapeHtml(invoice.notes)}"</div>` : ''}
  <div class="sep-single"></div>
  <div class="sign">
    <div>Picker Name: ___________________________</div>
    <div>Packed At:   ______:______  [ ] Verified</div>
  </div>
  <div class="sep-double"></div>
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 150);
    };
  </script>
</body>
</html>`;
}

function buildPrintHtml(invoice: OperationalInvoiceDto): string {
  const docTitle = 'OPERATIONAL INVOICE / BILL';
  const docNo = invoice.invoiceReference;
  const dateFormatted = formatDateEnIn(invoice.invoiceDate);

  const itemRows = invoice.items
    .map(
      (item, idx) => `
      <tr>
        <td class="num">${idx + 1}</td>
        <td>
          <div class="prod-name">${escapeHtml(item.productName)}</div>
          <div class="prod-sub">${item.salesQty} ${escapeHtml(item.salesUnit)}</div>
        </td>
        <td class="mono">${escapeHtml(item.sku)}</td>
        <td class="num mono">${escapeHtml(item.baseQtyFormatted)} ${escapeHtml(item.baseUnit)}</td>
        <td class="num mono">${formatInr(item.unitPriceInr)}</td>
        <td class="num mono bold">${formatInr(item.lineTotalInr)}</td>
      </tr>`
    )
    .join('');

  const statusOrNoticeBar = `<div class="notice-bar">
        <strong>Statutory Notice:</strong> Operational order bill — GST / e-Way Bill is not configured in this demo backend. No GSTIN, HSN, or e-Way Bill numbers are fabricated.
      </div>`;

  const totalsRows = `
      <div class="tot-row"><span>Subtotal</span><span class="mono">${formatInr(invoice.subtotalInr)}</span></div>
      <div class="tot-row"><span>Delivery Charge (${escapeHtml(invoice.totalWeightKg)} kg)</span><span class="mono">${formatInr(invoice.deliveryChargeInr)}</span></div>
      <div class="tot-row"><span>GST / Statutory Tax</span><span class="muted">Not configured</span></div>
      <div class="tot-row grand"><span>Grand Total</span><span class="mono">${formatInr(invoice.totalAmountInr)}</span></div>
    `;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docNo)}</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Arial, sans-serif;
      color: #1f2929;
      margin: 0;
      padding: 0;
      font-size: 12px;
      line-height: 1.45;
      background: #ffffff;
    }
    .doc-wrap { width: 100%; }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid #2c4346;
      padding-bottom: 12px;
      margin-bottom: 14px;
    }
    .title { font-size: 19px; font-weight: 800; letter-spacing: 0.02em; color: #1b2b21; }
    .subtitle { font-size: 11px; color: #637368; margin-top: 2px; }
    .meta-box { text-align: right; font-size: 11.5px; }
    .meta-box div { margin-bottom: 2px; }
    .mono { font-family: 'JetBrains Mono', Consolas, monospace; font-variant-numeric: tabular-nums; }
    .bold { font-weight: 700; }
    .muted { color: #687373; }
    .party-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 12px;
    }
    .party-card {
      border: 1px solid #d9dfd6;
      border-radius: 6px;
      padding: 10px 12px;
      background: #fafaf7;
    }
    .party-head {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #5b7f67;
      margin-bottom: 5px;
    }
    .party-name { font-size: 13px; font-weight: 700; color: #1f2929; margin-bottom: 2px; }
    .notice-bar {
      background: #fdf6e9;
      border: 1px solid #e8c589;
      color: #6f4608;
      padding: 8px 10px;
      border-radius: 6px;
      font-size: 11px;
      margin-bottom: 12px;
    }
    .dispatch-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 18px;
      background: #f2f5f0;
      border: 1px solid #dce3d7;
      padding: 9px 12px;
      border-radius: 6px;
      font-size: 11px;
      margin-bottom: 12px;
    }
    .dispatch-bar span { color: #637368; }
    .notes-full { width: 100%; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 14px; }
    th {
      background: #eef2ec;
      border-top: 1px solid #cbd5c8;
      border-bottom: 1px solid #cbd5c8;
      padding: 7px 8px;
      text-align: left;
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #2c4346;
    }
    td {
      border-bottom: 1px solid #e6ebe3;
      padding: 7px 8px;
      vertical-align: top;
    }
    .num { text-align: right; }
    .prod-name { font-weight: 600; color: #1f2929; }
    .prod-sub { font-size: 10.5px; color: #687373; }
    .totals-wrap { display: flex; justify-content: flex-end; margin-bottom: 28px; }
    .totals-box {
      width: 280px;
      border: 1px solid #d9dfd6;
      border-radius: 6px;
      padding: 10px 12px;
      background: #fafaf7;
    }
    .tot-row {
      display: flex;
      justify-content: space-between;
      padding: 3px 0;
      font-size: 11.5px;
    }
    .tot-row.grand {
      border-top: 1.5px solid #2c4346;
      margin-top: 6px;
      padding-top: 6px;
      font-size: 13.5px;
      font-weight: 800;
      color: #1b2b21;
    }
    .signatures {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 40px;
      margin-top: 36px;
      margin-bottom: 20px;
    }
    .sig-line {
      border-top: 1px solid #687373;
      padding-top: 6px;
      font-size: 11px;
      color: #4a5555;
      text-align: center;
    }
    .footer {
      border-top: 1px solid #d9dfd6;
      padding-top: 8px;
      display: flex;
      justify-content: space-between;
      font-size: 10.5px;
      color: #687373;
    }
  </style>
</head>
<body>
  <div class="doc-wrap">
    <div class="header">
      <div>
        <div class="title">${docTitle}</div>
        <div class="subtitle">Wholesale Bulk Grocery B2B Platform · Operational Document</div>
      </div>
      <div class="meta-box">
        <div><strong>Doc No:</strong> <span class="mono">${escapeHtml(docNo)}</span></div>
        <div><strong>Order Ref:</strong> <span class="mono">${escapeHtml(invoice.bookingNumber)}</span></div>
        <div><strong>Date:</strong> ${escapeHtml(dateFormatted)}</div>
      </div>
    </div>

    <div class="party-grid">
      <div class="party-card">
        <div class="party-head">Supplier / Dispatch Godown</div>
        <div class="party-name">${escapeHtml(invoice.godownName)}</div>
        <div>Code: <span class="mono">${escapeHtml(invoice.godownCode)}</span></div>
        <div class="muted">${escapeHtml(invoice.godownAddress)}</div>
      </div>
      <div class="party-card">
        <div class="party-head">Buyer / Receiver</div>
        <div class="party-name">${escapeHtml(invoice.buyerShopName || invoice.buyerName)}</div>
        <div>Buyer ID: <span class="mono">${escapeHtml(invoice.buyerId)}</span> · Phone: <span class="mono">${escapeHtml(invoice.buyerPhone)}</span></div>
        <div class="muted">${escapeHtml(invoice.deliveryAddress)}${invoice.deliveryPincode ? ` (${escapeHtml(invoice.deliveryPincode)})` : ''}</div>
      </div>
    </div>

    ${statusOrNoticeBar}

    <table>
      <thead>
        <tr>
          <th class="num" style="width: 34px;">#</th>
          <th>Product Description</th>
          <th style="width: 110px;">SKU</th>
          <th class="num" style="width: 96px;">Qty (Base)</th>
          <th class="num" style="width: 90px;">Rate / Unit</th>
          <th class="num" style="width: 100px;">Amount</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows}
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="totals-box">
        ${totalsRows}
      </div>
    </div>

    <div class="signatures">
      <div class="sig-line">Receiver Acknowledgment &amp; Stamp</div>
      <div class="sig-line">Authorized Signatory (${escapeHtml(invoice.godownCode)})</div>
    </div>

    <div class="footer">
      <div>Document: <span class="mono">${escapeHtml(docNo)}</span> · Order <span class="mono">${escapeHtml(invoice.bookingNumber)}</span></div>
      <div>Order Status: <strong>${escapeHtml(invoice.bookingStatus)}</strong></div>
    </div>
  </div>
  <script>
    window.onload = function () {
      setTimeout(function () { window.print(); }, 150);
    };
  </script>
</body>
</html>`;
}

function openPrintWindow(html: string): void {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) {
    throw new Error('Popup blocked. Please allow popups for this site to print/save PDF.');
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}

export function printOperationalBill(invoice: OperationalInvoiceDto): void {
  openEwayPrintWindow(mapBookingBillToEway(invoice));
}

export function printPickTicketKot(invoice: OperationalInvoiceDto): void {
  openPrintWindow(buildKotTicketHtml(invoice));
}
