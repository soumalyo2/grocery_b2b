import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Printer, Save, Truck } from 'lucide-react';
import { ModalCard } from './ModalCard';
import { staffPosApi } from '../services/api';
import { printPosInvoice } from '../utils/printBill';
import {
  buildEwayPrintSheetHtml,
  EWAY_PRINT_CSS,
  mapPosInvoiceToEway,
} from '../../../shared/utils/ewayInvoiceHtml';

export function EwayPrintPreviewModal({
  open,
  token,
  invoice,
  onClose,
  onInvoiceUpdated,
}: {
  open: boolean;
  token: string;
  invoice: any | null;
  onClose: () => void;
  onInvoiceUpdated?: (inv: any) => void;
}) {
  const [current, setCurrent] = useState<any | null>(invoice);
  const [showDispatchEditor, setShowDispatchEditor] = useState(false);
  const [showEwayHeader, setShowEwayHeader] = useState(Boolean(invoice?.eway_bill_no));
  const [showPaymentSummary, setShowPaymentSummary] = useState(Number(invoice?.due_amount_paise ?? 0) > 0);
  const [showSignatory, setShowSignatory] = useState(true);

  const [ewayBillNo, setEwayBillNo] = useState('');
  const [transportMode, setTransportMode] = useState('1 - Road');
  const [approxDistanceKm, setApproxDistanceKm] = useState('');
  const [ewayValidUpto, setEwayValidUpto] = useState('');
  const [transporterId, setTransporterId] = useState('');
  const [transporterName, setTransporterName] = useState('');
  const [transportDocNo, setTransportDocNo] = useState('');
  const [transportDocDate, setTransportDocDate] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [cewbNo, setCewbNo] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    setCurrent(invoice);
    if (!invoice) return;
    setShowEwayHeader(Boolean(invoice.eway_bill_no));
    setShowPaymentSummary(Number(invoice.due_amount_paise ?? 0) > 0);
    setEwayBillNo(invoice.eway_bill_no || '');
    setTransportMode(invoice.transport_mode || '1 - Road');
    setApproxDistanceKm(invoice.approx_distance_km != null ? String(invoice.approx_distance_km) : '');
    setEwayValidUpto(invoice.eway_valid_upto || '');
    setTransporterId(invoice.transporter_id || '');
    setTransporterName(invoice.transporter_name || '');
    setTransportDocNo(invoice.transport_doc_no || '');
    setTransportDocDate(invoice.transport_doc_date || '');
    setVehicleNo(invoice.vehicle_no || '');
    setCewbNo(invoice.cewb_no || '');
    setSavedMsg(null);
  }, [invoice]);

  if (!current) return null;

  const handleSaveDispatch = async () => {
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await staffPosApi.updateInvoiceDispatch(token, current.id, {
        ewayBillNo: ewayBillNo.trim() || null,
        transportMode: transportMode.trim() || '1 - Road',
        approxDistanceKm: approxDistanceKm.trim() ? Number(approxDistanceKm) : null,
        ewayValidUpto: ewayValidUpto.trim() || null,
        transporterId: transporterId.trim() || null,
        transporterName: transporterName.trim() || null,
        transportDocNo: transportDocNo.trim() || null,
        transportDocDate: transportDocDate.trim() || null,
        vehicleNo: vehicleNo.trim().toUpperCase() || null,
        cewbNo: cewbNo.trim() || null,
      });
      setCurrent(res.invoice);
      onInvoiceUpdated?.(res.invoice);
      if (ewayBillNo.trim()) setShowEwayHeader(true);
      setSavedMsg('Dispatch details saved');
    } finally {
      setSaving(false);
    }
  };

  const previewHtml = buildEwayPrintSheetHtml(mapPosInvoiceToEway(current), {
    showEwayHeader,
    showPaymentSummary,
    showSignatory,
  });

  return (
    <ModalCard
      open={open}
      onClose={onClose}
      size="xl"
      icon={<Printer size={18} />}
      title={`A4 Bill Preview — ${current.invoice_number}`}
      subtitle="Monochrome A4 e-Way Bill / Tax Invoice layout"
      footerLeft={
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', fontSize: 12 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={showEwayHeader} onChange={(e) => setShowEwayHeader(e.target.checked)} />
            Print with e-Way Bill header
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={showPaymentSummary} onChange={(e) => setShowPaymentSummary(e.target.checked)} />
            Include Payment Summary line
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={showSignatory} onChange={(e) => setShowSignatory(e.target.checked)} />
            Receiver Signatory line
          </label>
        </div>
      }
      footerRight={
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              printPosInvoice(current, { showEwayHeader, showPaymentSummary, showSignatory })
            }
          >
            <Printer size={14} /> Print A4 Bill
          </button>
        </div>
      }
    >
      {/* Collapsible Edit Dispatch / e-Way Details */}
      <div className="card" style={{ padding: '10px 14px' }}>
        <button
          type="button"
          onClick={() => setShowDispatchEditor((v) => !v)}
          style={{
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'none',
            border: 'none',
            padding: 0,
            cursor: 'pointer',
            color: 'var(--pos-charcoal)',
            fontFamily: 'inherit',
            fontWeight: 700,
            fontSize: 12.5,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Truck size={14} /> Edit Dispatch / e-Way Details (Optional)
          </span>
          {showDispatchEditor ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
        </button>

        {showDispatchEditor && (
          <div style={{ marginTop: 12, display: 'grid', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 8 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>e-Way Bill No</label>
                <input className="input mono-id" value={ewayBillNo} onChange={(e) => setEwayBillNo(e.target.value)} placeholder="12-digit NIC EWB #" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Mode</label>
                <select className="select" value={transportMode} onChange={(e) => setTransportMode(e.target.value)}>
                  <option value="1 - Road">1 - Road</option>
                  <option value="2 - Rail">2 - Rail</option>
                  <option value="3 - Air">3 - Air</option>
                  <option value="4 - Ship">4 - Ship</option>
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Approx Distance (KM)</label>
                <input className="input tabular" type="number" min={0} value={approxDistanceKm} onChange={(e) => setApproxDistanceKm(e.target.value)} placeholder="e.g. 5" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Valid Upto</label>
                <input className="input" value={ewayValidUpto} onChange={(e) => setEwayValidUpto(e.target.value)} placeholder="e.g. 2026-12-30 23:59" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Transporter ID</label>
                <input className="input mono-id" value={transporterId} onChange={(e) => setTransporterId(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Transporter Name</label>
                <input className="input" value={transporterName} onChange={(e) => setTransporterName(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Transport Doc No</label>
                <input className="input mono-id" value={transportDocNo} onChange={(e) => setTransportDocNo(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Transport Doc Date</label>
                <input className="input" value={transportDocDate} onChange={(e) => setTransportDocDate(e.target.value)} placeholder="29-Dec-26" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>Vehicle No</label>
                <input className="input mono-id" style={{ textTransform: 'uppercase' }} value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value.toUpperCase())} placeholder="WB19K0908" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>CEWB No</label>
                <input className="input mono-id" value={cewbNo} onChange={(e) => setCewbNo(e.target.value)} />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10 }}>
              {savedMsg && <span style={{ fontSize: 12, color: 'var(--pos-sage)', fontWeight: 700 }}>{savedMsg}</span>}
              <button type="button" className="btn btn-primary" disabled={saving} onClick={handleSaveDispatch}>
                <Save size={13} /> {saving ? 'Saving...' : 'Save Dispatch Details'}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Soft Gray Desk Framing Pure-White A4 Sheet */}
      <div
        style={{
          background: '#D5D8DC',
          padding: 18,
          borderRadius: 10,
          overflowX: 'auto',
        }}
      >
        <style>{EWAY_PRINT_CSS}</style>
        <div
          style={{ boxShadow: '0 8px 28px rgba(0,0,0,0.22)' }}
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      </div>
    </ModalCard>
  );
}
