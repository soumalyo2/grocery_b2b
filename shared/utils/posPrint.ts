export interface PrintableDueReceipt {
  receiptRef: string;
  invoiceNumber: string;
  customerName: string;
  customerPhone?: string | null;
  previousDuePaise: number;
  amountPaidPaise: number;
  paymentMode: string;
  referenceNo?: string | null;
  remainingDuePaise: number;
  collectedAt: string;
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function printDueReceipt(receipt: PrintableDueReceipt): void {
  const win = window.open('', '_blank', 'width=640,height=720');
  if (!win) return;

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(receipt.receiptRef)}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    body { font-family: 'JetBrains Mono', monospace; color: #1B2B21; font-size: 12px; margin: 0; }
    .card { border: 1px solid #DCE3D7; border-radius: 8px; padding: 16px; background: #F7F9F5; }
    .head { border-bottom: 2px solid #1B2B21; padding-bottom: 10px; margin-bottom: 14px; display: flex; justify-content: space-between; }
    .title { font-size: 16px; font-weight: 700; }
    .row { display: flex; justify-content: space-between; padding: 6px 0; border-bottom: 1px dashed #DCE3D7; font-variant-numeric: tabular-nums; }
    .row:last-child { border-bottom: none; }
    .total { font-size: 14px; font-weight: 700; color: #5B7F67; }
    .due { font-size: 14px; font-weight: 700; color: #B85248; }
  </style>
</head>
<body>
  <div class="card">
    <div class="head">
      <div>
        <div class="title">DUE COLLECTION RECEIPT</div>
        <div>Invoice: <strong>${esc(receipt.invoiceNumber)}</strong></div>
      </div>
      <div style="text-align:right;">
        <div><strong>${esc(receipt.receiptRef)}</strong></div>
        <div style="font-size:11px;color:#5C6D62;">${esc(receipt.collectedAt)}</div>
      </div>
    </div>
    <div class="row"><span>Customer</span><strong>${esc(receipt.customerName)} ${receipt.customerPhone ? `(${esc(receipt.customerPhone)})` : ''}</strong></div>
    <div class="row"><span>Payment Mode</span><strong>${esc(receipt.paymentMode)}${receipt.referenceNo ? ` · Ref: ${esc(receipt.referenceNo)}` : ''}</strong></div>
    <div class="row"><span>Previous Due</span><strong>${fmtPaise(receipt.previousDuePaise)}</strong></div>
    <div class="row total"><span>Amount Paid Now</span><span>${fmtPaise(receipt.amountPaidPaise)}</span></div>
    <div class="row due"><span>Remaining Due</span><span>${fmtPaise(receipt.remainingDuePaise)}</span></div>
  </div>
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
}
