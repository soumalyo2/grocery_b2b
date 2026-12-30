import type { OperationalInvoiceDto } from '../types';
import { generateQrSvg } from './qrSvg';
import { computeLineTotalPaise, formatLooseQty } from './looseQty';

export interface EwayInvoiceItem {
  hsnCode: string;
  productName: string;
  qtyText: string;
  taxablePaise: number;
  cgstRate: number;
  sgstRate: number;
}

export interface EwayInvoiceData {
  docNo: string;
  docDateRaw: string;
  ewayBillNo: string;
  transportMode: string;
  generatedByGstin: string;
  approxDistanceKm: number | null;
  supplyType: string;
  transactionType: string;
  generatedDateRaw: string;
  validUptoRaw: string;

  sellerName: string;
  sellerGstin: string;
  sellerState: string;
  dispatchAddress: string;
  dispatchCity: string;

  buyerName: string;
  buyerGstin: string;
  buyerState: string;
  shipToAddress: string;

  items: EwayInvoiceItem[];
  taxableTotalPaise: number;
  cgstTotalPaise: number;
  sgstTotalPaise: number;
  otherAmtPaise: number;
  deliveryFeePaise: number;
  roundOffPaise: number;
  totalInvPaise: number;

  transporterId: string;
  transporterName: string;
  transportDocNo: string;
  transportDocDate: string;
  vehicleNo: string;
  cewbNo: string;

  // Optional counter payment footer
  cashPaidPaise?: number;
  upiPaidPaise?: number;
  dueAmountPaise?: number;
  staffCode?: string;
}

function esc(v: unknown): string {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtInrPlain(paise: number): string {
  const abs = Math.abs(paise) / 100;
  return abs.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtOtherAmt(paise: number): string {
  if (paise === 0) return '0.00';
  if (paise < 0) return `(-)${fmtInrPlain(paise)}`;
  return fmtInrPlain(paise);
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function fmtShortEwayDate(raw?: string | null): string {
  if (!raw) return '';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return String(raw);
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const dd = ist.getUTCDate();
  const mon = MONTHS_SHORT[ist.getUTCMonth()];
  const yy = String(ist.getUTCFullYear()).slice(-2);
  return `${dd}-${mon}-${yy}`;
}

export function fmtShortEwayDateTime(raw?: string | null): string {
  if (!raw) return '';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return String(raw);
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const dd = ist.getUTCDate();
  const mon = MONTHS_SHORT[ist.getUTCMonth()];
  const yy = String(ist.getUTCFullYear()).slice(-2);
  let hr = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  const ampm = hr >= 12 ? 'PM' : 'AM';
  hr = hr % 12 || 12;
  return `${dd}-${mon}-${yy} ${hr}:${min} ${ampm}`;
}

export function mapPosInvoiceToEway(inv: any): EwayInvoiceData {
  const itemsRaw: any[] = inv.items || [];
  const isTaxEnabled = inv.is_tax_enabled === 1 || inv.is_tax_enabled === true;

  let taxableSum = 0;
  let totalTaxSum = 0;

  const items: EwayInvoiceItem[] = itemsRaw.map((it) => {
    const isLoose = it.is_loose_line === 1 || it.is_loose === 1;
    const qtyMilli = it.qty_milli ? Number(it.qty_milli) : Math.round(Number(it.qty ?? 0) * 1000);
    const qty = Number(it.qty ?? 0);
    const unitPrice = Number(it.rate_per_base_unit_paise ?? it.unit_price_paise ?? 0);
    const lineTaxable = isLoose ? computeLineTotalPaise(qtyMilli, unitPrice) : Math.round(qty * unitPrice);
    const lineTax = isTaxEnabled ? Number(it.tax_amount_paise ?? 0) : 0;
    const gstPct = isTaxEnabled ? Number(it.gst_rate_percent ?? 0) : 0;
    const halfGst = Number((gstPct / 2).toFixed(2));
    taxableSum += lineTaxable;
    totalTaxSum += lineTax;
    const unitLabel = String(it.unit_type || 'PCS').toUpperCase();
    const qtyText = isLoose
      ? formatLooseQty(qtyMilli, unitLabel)
      : `${Number.isInteger(qty) ? qty.toLocaleString('en-IN') : String(qty)} ${unitLabel}`;
    const descSuffix = isLoose ? ` (LOOSE · ₹${fmtInrPlain(unitPrice)}/${it.unit_type || 'unit'})` : '';
    return {
      hsnCode: String(it.hsn_code || ''),
      productName: `${String(it.product_name || '').toUpperCase()}${descSuffix}`,
      qtyText,
      taxablePaise: lineTaxable,
      cgstRate: halfGst,
      sgstRate: halfGst,
    };
  });

  const cgstTotalPaise = Math.floor(totalTaxSum / 2);
  const sgstTotalPaise = totalTaxSum - cgstTotalPaise;
  const deliveryFeePaise = Number(inv.delivery_fee_paise ?? 0);
  const totalInvPaise = Number(inv.total_amount_paise ?? taxableSum + totalTaxSum + deliveryFeePaise);
  const otherAmtPaise = totalInvPaise - (taxableSum + cgstTotalPaise + sgstTotalPaise);

  const hubName = inv.godown_name || inv.branch_name || 'M. I. TRADERS';
  const hubState = inv.godown_state || 'West Bengal';
  const hubCity = inv.godown_city || (String(hubName).includes('Howrah') ? 'Howrah' : String(hubName).includes('Kolkata') ? 'Kolkata' : 'Barasat');
  const dispatchParts = [
    inv.godown_address,
    inv.godown_phone ? `PHONE NO.${inv.godown_phone}` : '',
    inv.godown_mobile ? `MOBILE NO - ${inv.godown_mobile}` : '',
    [hubCity, hubState, inv.godown_pincode].filter(Boolean).join(' '),
  ].filter(Boolean);

  const isDelivery = (inv.fulfillment_type || inv.order_type) === 'DELIVERY';
  const custPhone = inv.customer_phone ? `PHONE- ${inv.customer_phone}` : '';
  const shipTo = isDelivery
    ? [inv.customer_address || `Delivery — ${inv.customer_name || ''}`, custPhone, [hubState, inv.customer_pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ')
    : [`Counter Pickup — ${hubName}`, custPhone].filter(Boolean).join(', ');

  let cashPaid = 0;
  let upiPaid = 0;
  (inv.payments || []).forEach((p: any) => {
    if (p.payment_mode === 'CASH') cashPaid += Number(p.amount_paise || 0);
    if (p.payment_mode === 'UPI') upiPaid += Number(p.amount_paise || 0);
  });

  return {
    docNo: `Tax Invoice - ${inv.invoice_number || ''}`,
    docDateRaw: inv.created_at || '',
    ewayBillNo: inv.eway_bill_no || '',
    transportMode: inv.transport_mode || '1 - Road',
    generatedByGstin: inv.godown_gstin || '',
    approxDistanceKm: inv.approx_distance_km ?? null,
    supplyType: inv.supply_type || 'Outward-Supply',
    transactionType: inv.transaction_type || 'Regular',
    generatedDateRaw: inv.eway_generated_at || inv.created_at || '',
    validUptoRaw: inv.eway_valid_upto || '',

    sellerName: String(inv.godown_legal_name || 'M. I. TRADERS').toUpperCase(),
    sellerGstin: inv.godown_gstin || '',
    sellerState: hubState,
    dispatchAddress: dispatchParts.join(', '),
    dispatchCity: hubCity,

    buyerName: String(inv.customer_shop_name || inv.customer_name || 'WALK-IN CASH CUSTOMER').toUpperCase(),
    buyerGstin: inv.customer_gstin || '',
    buyerState: hubState,
    shipToAddress: shipTo,

    items,
    taxableTotalPaise: taxableSum,
    cgstTotalPaise,
    sgstTotalPaise,
    otherAmtPaise,
    deliveryFeePaise,
    roundOffPaise: Number(inv.round_off_paise ?? 0),
    totalInvPaise,

    transporterId: inv.transporter_id || '',
    transporterName: inv.transporter_name || '',
    transportDocNo: inv.transport_doc_no || '',
    transportDocDate: inv.transport_doc_date || '',
    vehicleNo: inv.vehicle_no || '',
    cewbNo: inv.cewb_no || '',

    cashPaidPaise: cashPaid,
    upiPaidPaise: upiPaid,
    dueAmountPaise: Number(inv.due_amount_paise ?? 0),
    staffCode: inv.created_by_code || '',
  };
}

export function mapBookingBillToEway(bill: OperationalInvoiceDto): EwayInvoiceData {
  let taxableSum = 0;
  const items: EwayInvoiceItem[] = (bill.items || []).map((it) => {
    const linePaise = Math.round(Number(it.lineTotalInr || 0) * 100);
    taxableSum += linePaise;
    return {
      hsnCode: '',
      productName: String(it.productName || '').toUpperCase(),
      qtyText: `${Number(it.salesQty || 0).toLocaleString('en-IN')} ${String(it.salesUnit || 'BAG').toUpperCase()}`,
      taxablePaise: linePaise,
      cgstRate: 0,
      sgstRate: 0,
    };
  });

  const deliveryFeePaise = Math.round(Number(bill.deliveryChargeInr || 0) * 100);
  const totalInvPaise = Math.round(Number(bill.totalAmountInr || 0) * 100);
  const otherAmtPaise = totalInvPaise - taxableSum;

  const hubState = bill.godownState || 'West Bengal';
  const hubCity = bill.godownCity || (bill.godownName.includes('Howrah') ? 'Howrah' : bill.godownName.includes('Kolkata') ? 'Kolkata' : 'Barasat');
  const dispatchParts = [
    bill.godownAddress,
    bill.godownPhone ? `PHONE NO.${bill.godownPhone}` : '',
    bill.godownMobile ? `MOBILE NO - ${bill.godownMobile}` : '',
    [hubCity, hubState, bill.godownPincode].filter(Boolean).join(' '),
  ].filter(Boolean);

  const shipTo = [
    bill.deliveryAddress || `Counter Pickup — ${bill.godownName}`,
    bill.buyerPhone ? `PHONE- ${bill.buyerPhone}` : '',
    [hubState, bill.deliveryPincode].filter(Boolean).join(' '),
  ]
    .filter(Boolean)
    .join(', ');

  return {
    docNo: `Tax Invoice - ${bill.bookingNumber || bill.invoiceReference}`,
    docDateRaw: bill.invoiceDate || '',
    ewayBillNo: bill.ewayBillNo || '',
    transportMode: bill.transportMode || '1 - Road',
    generatedByGstin: bill.godownGstin || '',
    approxDistanceKm: bill.approxDistanceKm ?? null,
    supplyType: bill.supplyType || 'Outward-Supply',
    transactionType: bill.transactionType || 'Regular',
    generatedDateRaw: bill.ewayGeneratedAt || bill.invoiceDate || '',
    validUptoRaw: bill.ewayValidUpto || '',

    sellerName: String(bill.godownLegalName || 'M. I. TRADERS').toUpperCase(),
    sellerGstin: bill.godownGstin || '',
    sellerState: hubState,
    dispatchAddress: dispatchParts.join(', '),
    dispatchCity: hubCity,

    buyerName: String(bill.buyerShopName || bill.buyerName || 'WALK-IN CASH CUSTOMER').toUpperCase(),
    buyerGstin: bill.buyerGstin || '',
    buyerState: hubState,
    shipToAddress: shipTo,

    items,
    taxableTotalPaise: taxableSum,
    cgstTotalPaise: 0,
    sgstTotalPaise: 0,
    otherAmtPaise,
    deliveryFeePaise,
    roundOffPaise: bill.roundOffPaise ?? 0,
    totalInvPaise,

    transporterId: bill.transporterId || '',
    transporterName: bill.transporterName || '',
    transportDocNo: bill.transportDocNo || '',
    transportDocDate: bill.transportDocDate || '',
    vehicleNo: bill.vehicleNo || bill.vehicleNumber || '',
    cewbNo: bill.cewbNo || '',
  };
}

export function buildEwayPrintSheetHtml(
  data: EwayInvoiceData,
  options: { showEwayHeader?: boolean; showPaymentSummary?: boolean; showSignatory?: boolean } = {}
): string {
  const hasEway = Boolean(data.ewayBillNo?.trim());
  const centerTitle = hasEway || options.showEwayHeader ? 'e-Way Bill' : 'Tax Invoice';
  const qrCaption = hasEway || options.showEwayHeader ? 'e-Way Bill' : 'Invoice QR';
  const docDate = fmtShortEwayDate(data.docDateRaw);
  const genDate = fmtShortEwayDateTime(data.generatedDateRaw);
  const validUpto = fmtShortEwayDateTime(data.validUptoRaw);

  const qrPayload = hasEway
    ? `${data.ewayBillNo}|${data.sellerGstin}|${data.docNo}|${docDate}|${fmtInrPlain(data.totalInvPaise)}`
    : `${data.sellerName}|${data.docNo}|${docDate}|${fmtInrPlain(data.totalInvPaise)}`;
  const qrSvg = generateQrSvg(qrPayload, 88);

  const rowsHtml = data.items
    .map(
      (it) => `
      <tr class="eway-item-row">
        <td class="eway-hsn">${esc(it.hsnCode || '')}</td>
        <td class="eway-desc">${esc(it.productName)}</td>
        <td class="eway-num">${esc(it.qtyText)}</td>
        <td class="eway-num">${fmtInrPlain(it.taxablePaise)}</td>
        <td class="eway-num">${it.cgstRate.toFixed(2)}+${it.sgstRate.toFixed(2)}</td>
      </tr>`
    )
    .join('');

  const otherSub =
    data.deliveryFeePaise > 0 ? `<div class="eway-micro">Incl. Delivery ₹${fmtInrPlain(data.deliveryFeePaise)}</div>` : '';

  const showPayFooter = options.showPaymentSummary ?? Boolean((data.dueAmountPaise ?? 0) > 0);
  const payFooterHtml = showPayFooter
    ? `<div class="eway-pay-footer">
         Payment: Cash ₹${fmtInrPlain(data.cashPaidPaise ?? 0)} · UPI ₹${fmtInrPlain(data.upiPaidPaise ?? 0)} · Due ₹${fmtInrPlain(data.dueAmountPaise ?? 0)}${
           data.staffCode ? ` · Staff: ${esc(data.staffCode)}` : ''
         }
       </div>`
    : '';

  return `
  <div class="eway-a4-sheet">
    <!-- Top Header Row -->
    <div class="eway-top-grid">
      <div class="eway-top-left">
        <div><span class="eway-lbl">Doc No:</span> <strong>${esc(data.docNo)}</strong></div>
        <div><span class="eway-lbl">Date :</span> <strong>${esc(docDate)}</strong></div>
      </div>
      <div class="eway-top-center">${esc(centerTitle)}</div>
      <div class="eway-top-right">
        <div class="eway-qr-caption">${esc(qrCaption)}</div>
        <div class="eway-qr-box">${qrSvg}</div>
      </div>
    </div>

    <hr class="eway-rule" />

    <!-- 1. e-Way Bill Details -->
    <div class="eway-sec-title">1. e-Way Bill Details</div>
    <div class="eway-sec1-grid">
      <div class="eway-kv-col">
        <div><span class="eway-lbl">e-Way Bill No:</span> <strong>${esc(data.ewayBillNo)}</strong></div>
        <div><span class="eway-lbl">Generated By :</span> <strong>${esc(data.generatedByGstin)}</strong></div>
        <div><span class="eway-lbl">Supply Type :</span> <strong>${esc(data.supplyType)}</strong></div>
      </div>
      <div class="eway-kv-col">
        <div><span class="eway-lbl">Mode :</span> <strong>${esc(data.transportMode)}</strong></div>
        <div><span class="eway-lbl">Approx Distance :</span> <strong>${data.approxDistanceKm ? `${data.approxDistanceKm} KM` : ''}</strong></div>
        <div><span class="eway-lbl">Transaction Type:</span> <strong>${esc(data.transactionType)}</strong></div>
      </div>
      <div class="eway-kv-col eway-kv-right">
        <div><span class="eway-lbl">Generated Date:</span> <strong>${esc(genDate)}</strong></div>
        <div><span class="eway-lbl">Valid Upto :</span> <strong>${esc(validUpto)}</strong></div>
      </div>
    </div>

    <hr class="eway-rule" />

    <!-- 2. Address Details -->
    <div class="eway-sec-title">2. Address Details</div>
    <div class="eway-addr-grid">
      <div>
        <div class="eway-addr-hdr">From</div>
        <div>${esc(data.sellerName)}</div>
        <div>GSTIN : ${esc(data.sellerGstin)}</div>
        <div>${esc(data.sellerState)}</div>
      </div>
      <div>
        <div class="eway-addr-hdr">To</div>
        <div>${esc(data.buyerName)}</div>
        <div>GSTIN : ${esc(data.buyerGstin)}</div>
        <div>${esc(data.buyerState)}</div>
      </div>
      <div>
        <div class="eway-addr-hdr">Dispatch From</div>
        <div>${esc(data.dispatchAddress)}</div>
      </div>
      <div>
        <div class="eway-addr-hdr">Ship To</div>
        <div>${esc(data.shipToAddress)}</div>
      </div>
    </div>

    <hr class="eway-rule" />

    <!-- 3. Goods Details -->
    <div class="eway-sec-title">3. Goods Details</div>
    <div class="eway-goods-wrap">
      <table class="eway-goods-table">
        <thead>
          <tr>
            <th style="width: 82px;">HSN<br/>Code</th>
            <th>Product Name &amp; Desc</th>
            <th class="eway-num" style="width: 96px;">Quantity</th>
            <th class="eway-num" style="width: 108px;">Taxable Amt</th>
            <th class="eway-num" style="width: 82px;">Tax Rate<br/>(C+S)</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
      ${
        options.showSignatory
          ? `<div class="eway-signatory"><span>Receiver's / Authorised Signatory</span></div>`
          : ''
      }
    </div>

    <hr class="eway-rule" />

    <!-- Totals Summary Bar -->
    <div class="eway-totals-grid">
      <div>
        <div class="eway-tot-row"><span>Tot. Taxable Amt:</span> <strong>${fmtInrPlain(data.taxableTotalPaise)}</strong></div>
        <div class="eway-tot-row"><span>CGST Amt :</span> <strong>${fmtInrPlain(data.cgstTotalPaise)}</strong></div>
      </div>
      <div>
        <div class="eway-tot-row"><span>Other Amt :</span> <strong>${fmtOtherAmt(data.otherAmtPaise)}</strong></div>
        ${otherSub}
        <div class="eway-tot-row"><span>SGST Amt :</span> <strong>${fmtInrPlain(data.sgstTotalPaise)}</strong></div>
      </div>
      <div class="eway-tot-right">
        <div class="eway-tot-row"><span>Total Inv Amt:</span> <strong>${fmtInrPlain(data.totalInvPaise)}</strong></div>
      </div>
    </div>

    <hr class="eway-rule" />

    <!-- 4. Transportation Details -->
    <div class="eway-sec-title">4. Transportation Details</div>
    <div class="eway-sec4-grid">
      <div>
        <div><span class="eway-lbl">Transporter ID</span> <strong>${esc(data.transporterId)}</strong></div>
        <div><span class="eway-lbl">Name</span> <strong>${esc(data.transporterName)}</strong></div>
      </div>
      <div>
        <div><span class="eway-lbl">Doc No.:</span> <strong>${esc(data.transportDocNo)}</strong></div>
        <div><span class="eway-lbl">Date :</span> <strong>${esc(data.transportDocDate)}</strong></div>
      </div>
    </div>

    <hr class="eway-rule" />

    <!-- 5. Vehicle Details -->
    <div class="eway-sec-title">5. Vehicle Details</div>
    <div class="eway-sec5-grid">
      <div style="display:flex;gap:22px;flex-wrap:wrap;">
        <span><span class="eway-lbl">Vehicle No.</span> <strong>${esc(data.vehicleNo)}</strong></span>
        <span><span class="eway-lbl">From :</span> <strong>${esc(data.dispatchCity)}</strong></span>
      </div>
      <div><span class="eway-lbl">CEWB No. :</span> <strong>${esc(data.cewbNo)}</strong></div>
    </div>

    ${payFooterHtml}
  </div>`;
}

export const EWAY_PRINT_CSS = `
  .eway-a4-sheet {
    background: #FFFFFF;
    color: #111111;
    font-family: 'Inter', Arial, Helvetica, sans-serif;
    font-size: 11px;
    line-height: 1.38;
    width: 100%;
    max-width: 794px;
    margin: 0 auto;
    padding: 18px 22px;
    box-sizing: border-box;
    font-variant-numeric: tabular-nums;
  }
  .eway-a4-sheet strong { font-weight: 700; color: #111111; }
  .eway-lbl { color: #333333; }
  .eway-rule { border: none; border-top: 1px solid #999999; margin: 8px 0; }
  .eway-top-grid {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: start;
    gap: 10px;
  }
  .eway-top-left { padding-top: 18px; display: grid; gap: 3px; font-size: 11px; }
  .eway-top-center { text-align: center; font-size: 15px; font-weight: 700; padding-top: 2px; }
  .eway-top-right { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
  .eway-qr-caption { font-size: 11px; font-weight: 700; width: 88px; text-align: center; }
  .eway-qr-box { width: 88px; height: 88px; display: block; }
  .eway-sec-title { font-size: 11.5px; font-weight: 700; margin-bottom: 5px; color: #111111; }
  .eway-sec1-grid {
    display: grid;
    grid-template-columns: 1.25fr 1.1fr 1.1fr;
    gap: 8px 14px;
    font-size: 10.5px;
  }
  .eway-kv-col { display: grid; gap: 3px; }
  .eway-kv-right { text-align: right; }
  .eway-addr-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px 24px;
    font-size: 10.5px;
  }
  .eway-addr-hdr { font-weight: 700; margin-bottom: 2px; color: #111111; }
  .eway-goods-wrap {
    min-height: 295px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .eway-goods-table { width: 100%; border-collapse: collapse; font-size: 10.5px; }
  .eway-goods-table thead th {
    text-align: left;
    font-weight: 700;
    padding: 4px 4px 6px;
    border-bottom: 1px solid #999999;
    background: transparent !important;
    color: #111111 !important;
    vertical-align: bottom;
  }
  .eway-goods-table tbody td {
    padding: 5px 4px;
    vertical-align: top;
    border-bottom: none;
    color: #111111;
  }
  .eway-item-row { page-break-inside: avoid; }
  .eway-hsn { font-family: 'JetBrains Mono', monospace; font-size: 10px; }
  .eway-desc { font-weight: 500; }
  .eway-num { text-align: right !important; white-space: nowrap; }
  .eway-signatory {
    display: flex;
    justify-content: flex-end;
    padding-top: 28px;
    font-size: 10px;
    color: #444444;
  }
  .eway-signatory span { border-top: 1px solid #888888; padding-top: 3px; min-width: 170px; text-align: center; }
  .eway-totals-grid {
    display: grid;
    grid-template-columns: 1.15fr 1fr 1fr;
    gap: 6px 16px;
    font-size: 11px;
    padding: 2px 0;
  }
  .eway-tot-row { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
  .eway-tot-right { display: flex; align-items: flex-start; justify-content: flex-end; }
  .eway-micro { font-size: 9.5px; color: #555555; text-align: right; }
  .eway-sec4-grid {
    display: grid;
    grid-template-columns: 1.5fr 1fr;
    gap: 6px 16px;
    font-size: 10.5px;
  }
  .eway-sec5-grid {
    display: grid;
    grid-template-columns: 1.5fr 1fr;
    gap: 6px 16px;
    font-size: 10.5px;
  }
  .eway-pay-footer {
    margin-top: 10px;
    padding-top: 6px;
    border-top: 1px dashed #999999;
    font-size: 10px;
    color: #333333;
  }
`;

export function openEwayPrintWindow(
  data: EwayInvoiceData,
  options: { showEwayHeader?: boolean; showPaymentSummary?: boolean; showSignatory?: boolean } = {}
): void {
  const win = window.open('', '_blank', 'width=860,height=980');
  if (!win) {
    window.alert('Please allow pop-ups to print the A4 invoice.');
    return;
  }
  const sheetHtml = buildEwayPrintSheetHtml(data, options);
  win.document.open();
  win.document.write(`<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${esc(data.docNo)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    html, body { margin: 0; padding: 0; background: #FFFFFF; color: #111111; }
    ${EWAY_PRINT_CSS}
  </style>
</head>
<body>
  ${sheetHtml}
  <script>
    window.onload = function() {
      setTimeout(function() { window.print(); }, 200);
    };
  </script>
</body>
</html>`);
  win.document.close();
}
