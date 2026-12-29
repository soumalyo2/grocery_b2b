import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Plus, Search, Send, Truck, Upload, X } from 'lucide-react';
import { API_URL, crmApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { TablePagination } from '../components/TablePagination';
import { KpiCard, ZoneHeader } from '../components/FourZoneUI';
import { fmtDateIn, TRUCK_STATUS_META } from '../utils/formatters';

export function TruckLoadsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [loads, setLoads] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [showWizard, setShowWizard] = useState(false);
  const [detailLoad, setDetailLoad] = useState<any | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Wizard state
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierGstin, setSupplierGstin] = useState('');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [ewayBillNo, setEwayBillNo] = useState('');
  const [invoicePhotoUrl, setInvoicePhotoUrl] = useState('');
  const [expectedDate, setExpectedDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [isBlindCount, setIsBlindCount] = useState(false);
  const [items, setItems] = useState<any[]>([]);
  const [wizardErrors, setWizardErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Reallocation state inside detail modal
  const [reallocItem, setReallocItem] = useState<any | null>(null);
  const [reallocFrom, setReallocFrom] = useState('');
  const [reallocTo, setReallocTo] = useState('');
  const [reallocQty, setReallocQty] = useState('');
  const [reallocReason, setReallocReason] = useState('');

  const showToast = (msg: string, type: 'ok' | 'err' = 'ok') => setToast({ type, msg });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const loadData = useCallback(async () => {
    try {
      const [tlRes, locRes, catRes] = await Promise.all([
        crmApi.getTruckLoads(token, statusFilter || undefined),
        crmApi.getLocations(token),
        crmApi.getProductsOverview(token),
      ]);
      setLoads(tlRes.truckLoads || []);
      const activeLocs = (locRes.locations || []).filter((l: any) => l.isActive);
      setLocations(activeLocs);
      setProducts(catRes.products || []);
    } catch {
      // ignore
    }
  }, [token, statusFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, search]);

  const addWizardItem = () => {
    const firstProd = products[0];
    const allocs: Record<string, number> = {};
    locations.forEach((l) => (allocs[l.id] = 0));
    setItems((prev) => [
      ...prev,
      {
        sku: firstProd?.sku || '',
        productName: firstProd?.name || '',
        salesUnit: firstProd?.salesUnit || 'Bag',
        unitWeightKg: firstProd?.unitWeightKg || 25,
        hsnCode: '',
        gstRate: 0,
        batchNo: '',
        expiryDate: '',
        totalLoadedQty: 100,
        unitCost: '',
        allocs,
      },
    ]);
  };

  const allItemsBalanced =
    items.length > 0 &&
    items.every((it) => {
      const sum = Object.values(it.allocs).reduce((acc: number, v: any) => acc + Number(v || 0), 0);
      return Number(it.totalLoadedQty) > 0 && sum === Number(it.totalLoadedQty);
    });

  const requiredHeaderValid =
    Boolean(vehicleNo.trim()) && Boolean(driverName.trim()) && Boolean(supplierName.trim()) && Boolean(expectedDate);

  const validateWizard = (): boolean => {
    const errs: Record<string, string> = {};
    if (!vehicleNo.trim()) errs.vehicleNo = 'Vehicle No is required';
    if (!driverName.trim()) errs.driverName = 'Driver Name is required';
    if (driverPhone.trim() && !/^[6-9]\d{9}$/.test(driverPhone.replace(/\D/g, ''))) {
      errs.driverPhone = 'Enter a valid 10-digit mobile number';
    }
    if (!supplierName.trim()) errs.supplierName = 'Supplier Name is required';
    if (supplierGstin.trim() && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(supplierGstin.trim().toUpperCase())) {
      errs.supplierGstin = 'Enter a valid 15-character GSTIN';
    }
    if (!expectedDate) errs.expectedDate = 'Expected arrival date is required';
    setWizardErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleCreateAndDispatch = async (dispatchNow: boolean) => {
    if (!validateWizard() || items.length === 0) {
      if (items.length === 0) showToast('Add at least one SKU / Batch row', 'err');
      return;
    }
    if (dispatchNow && !allItemsBalanced) {
      showToast('Every SKU row must have Planned Split equal to Total Loaded Qty before dispatch', 'err');
      return;
    }
    setSaving(true);
    try {
      const res = await crmApi.createTruckLoad(token, {
        vehicle_no: vehicleNo.trim().toUpperCase(),
        driver_name: driverName.trim(),
        driver_phone: driverPhone.replace(/\D/g, '') || undefined,
        supplier_name: supplierName.trim(),
        supplier_gstin: supplierGstin.trim().toUpperCase() || undefined,
        supplier_invoice_no: supplierInvoiceNo.trim().toUpperCase() || undefined,
        eway_bill_no: ewayBillNo.trim().toUpperCase() || undefined,
        invoice_photo_url: invoicePhotoUrl || undefined,
        expected_arrival_date: expectedDate,
        is_blind_count: isBlindCount,
        items: items.map((it) => ({
          sku: it.sku,
          product_name: it.productName,
          hsn_code: it.hsnCode || undefined,
          gst_rate: Number(it.gstRate || 0),
          sales_unit: it.salesUnit,
          unit_weight_kg: Number(it.unitWeightKg || 1),
          batch_no: it.batchNo.trim() || '',
          expiry_date: it.expiryDate || undefined,
          total_loaded_qty: Number(it.totalLoadedQty),
          unit_cost: Number(it.unitCost || 0),
          allocations: Object.entries(it.allocs)
            .filter(([, q]) => Number(q) > 0)
            .map(([gId, q], idx) => ({ godown_id: gId, stop_order: idx + 1, planned_qty: Number(q) })),
        })),
      });
      if (dispatchNow) {
        await crmApi.dispatchTruckLoad(token, res.truckLoad.id);
        showToast(`Dispatched ${res.truckLoad.truckLoadId}`);
      } else {
        showToast(`Saved Draft ${res.truckLoad.truckLoadId}`);
      }
      setShowWizard(false);
      setItems([]);
      setVehicleNo('');
      setDriverName('');
      setDriverPhone('');
      setSupplierName('');
      setSupplierGstin('');
      setSupplierInvoiceNo('');
      setEwayBillNo('');
      setInvoicePhotoUrl('');
      setWizardErrors({});
      await loadData();
    } catch (e: any) {
      showToast(e?.message || 'Failed to save truck load', 'err');
    } finally {
      setSaving(false);
    }
  };

  const openDetail = async (id: string) => {
    try {
      const res = await crmApi.getTruckLoadDetail(token, id);
      setDetailLoad(res.truckLoad);
    } catch (e: any) {
      showToast(e?.message || 'Failed to load detail', 'err');
    }
  };

  const filteredLoads = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return loads;
    return loads.filter(
      (l) =>
        String(l.truckLoadId || '').toLowerCase().includes(q) ||
        String(l.vehicleNo || '').toLowerCase().includes(q) ||
        String(l.supplierName || '').toLowerCase().includes(q) ||
        String(l.supplierInvoiceNo || '').toLowerCase().includes(q) ||
        String(l.ewayBillNo || '').toLowerCase().includes(q)
    );
  }, [loads, search]);

  const paged = useMemo(
    () => filteredLoads.slice((page - 1) * limit, page * limit),
    [filteredLoads, page, limit]
  );

  const kpis = useMemo(() => {
    const inTransit = loads.filter((l) => l.status === 'IN_TRANSIT').length;
    const partial = loads.filter((l) => l.status === 'PARTIALLY_RECEIVED').length;
    const discrep = loads.filter((l) => l.status === 'DISCREPANCY' || l.status === 'REFUSED').length;
    const completed = loads.filter((l) => l.status === 'COMPLETED').length;
    return { inTransit, partial, discrep, completed };
  }, [loads]);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            background: toast.type === 'err' ? 'var(--pos-due)' : 'var(--pos-navy)',
            color: '#FFFFFF',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toast.msg}
        </div>
      )}

      <ZoneHeader
        icon={Truck}
        title="Truck Loads & Dispatch"
        subtitle="Create split-delivery supplier truck manifests, allocate across godowns, and track unloading progress."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setShowWizard(true);
              if (items.length === 0) addWizardItem();
            }}
          >
            <Plus size={15} /> New Truck Load
          </button>
        }
      />

      <div className="kpi-grid-4">
        <KpiCard label="In Transit" value={kpis.inTransit} icon={Truck} valueColor="var(--pos-steel)" sublabel="En route to godowns" />
        <KpiCard label="Partially Received" value={kpis.partial} icon={Truck} valueColor="var(--pos-ochre)" sublabel="Some stops completed" />
        <KpiCard label="Discrepancies" value={kpis.discrep} icon={Truck} valueColor={kpis.discrep > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'} sublabel="Needs review / claim" />
        <KpiCard label="Completed" value={kpis.completed} icon={Truck} valueColor="var(--pos-sage)" sublabel="All stops reconciled" />
      </div>

      <div className="card" style={{ padding: '12px 14px', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 260px' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search TRK-..., vehicle no., supplier, invoice, or e-way bill..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[
              { id: '', label: 'All Loads' },
              { id: 'DRAFT', label: 'Draft' },
              { id: 'IN_TRANSIT', label: 'In Transit' },
              { id: 'PARTIALLY_RECEIVED', label: 'Partially Received' },
              { id: 'DISCREPANCY', label: 'Discrepancy' },
              { id: 'REFUSED', label: 'Refused' },
              { id: 'COMPLETED', label: 'Completed' },
            ].map((st) => (
              <button
                key={st.id || 'ALL'}
                type="button"
                className={`period-pill ${statusFilter === st.id ? 'active' : ''}`}
                onClick={() => setStatusFilter(st.id)}
              >
                {st.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Truck Load #</th>
                <th>Vehicle & Driver</th>
                <th>Supplier & Invoice</th>
                <th>ETA</th>
                <th>Stops</th>
                <th>Status</th>
                <th className="num-col">Action</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((l) => {
                const meta = TRUCK_STATUS_META[l.status] || { label: l.status, badgeClass: 'badge-muted' };
                const allocs = l.allocations || [];
                const hubMap = new Map<string, string>();
                allocs.forEach((a: any) => {
                  const code = a.godownCode || 'HUB';
                  const prev = hubMap.get(code);
                  const done = a.status === 'RECEIVED';
                  hubMap.set(code, prev === 'pending' ? 'pending' : done ? 'done' : 'pending');
                });
                return (
                  <tr key={l.id}>
                    <td>
                      <div className="mono-id" style={{ fontWeight: 800 }}>{l.truckLoadId}</div>
                      {l.isBlindCount && (
                        <span className="pill badge-preparing" style={{ fontSize: 10, marginTop: 3 }}>
                          Blind Count
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="mono-id" style={{ fontWeight: 700 }}>{l.vehicleNo}</div>
                      <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{l.driverName}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{l.supplierName}</div>
                      <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                        {l.supplierInvoiceNo || '—'} {l.ewayBillNo ? `· E-Way ${l.ewayBillNo}` : ''}
                      </div>
                    </td>
                    <td className="tabular" style={{ fontSize: 12.5 }}>{fmtDateIn(l.expectedArrivalDate)}</td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {[...hubMap.entries()].map(([code, state]) => (
                          <span
                            key={code}
                            className={`pill ${state === 'done' ? 'badge-active' : 'badge-packed'}`}
                            style={{ fontSize: 10.5, padding: '2px 7px' }}
                          >
                            {code} {state === 'done' ? '✓' : '⏳'}
                          </span>
                        ))}
                        {allocs.length === 0 && <span style={{ color: 'var(--pos-muted)', fontSize: 12 }}>No stops</span>}
                      </div>
                    </td>
                    <td>
                      <span className={`pill ${meta.badgeClass}`}>{meta.label}</span>
                    </td>
                    <td className="num-col">
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ fontSize: 12, padding: '5px 10px' }}
                        onClick={() => void openDetail(l.id)}
                      >
                        Inspect
                      </button>
                    </td>
                  </tr>
                );
              })}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--pos-muted)' }}>
                    No truck loads found. Click "+ New Truck Load" to create and dispatch a split supplier truck.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          total={filteredLoads.length}
          page={page}
          limit={limit}
          onPageChange={setPage}
          onLimitChange={setLimit}
          itemLabel="truck loads"
        />
      </div>

      {/* Create & Dispatch Wizard Centered Modal */}
      <ModalCard
        open={showWizard}
        onClose={() => setShowWizard(false)}
        size="xl"
        title="New Split-Delivery Truck Load"
        subtitle="Multi-batch SKU support & exact godown split validation"
        icon={<Truck size={18} />}
        footerLeft={
          <button type="button" className="btn btn-outline" onClick={() => setShowWizard(false)}>
            Cancel
          </button>
        }
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-outline"
              disabled={saving || !requiredHeaderValid || items.length === 0}
              onClick={() => void handleCreateAndDispatch(false)}
            >
              Save Draft
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || !requiredHeaderValid || !allItemsBalanced}
              onClick={() => void handleCreateAndDispatch(true)}
            >
              <Send size={14} /> Dispatch Truck
            </button>
          </div>
        }
      >
        <div className="modal-section-card" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Vehicle No *</label>
            <input
              className="input mono-id"
              value={vehicleNo}
              onChange={(e) => setVehicleNo(e.target.value.toUpperCase())}
              placeholder="WB-02-AB-1234"
            />
            {wizardErrors.vehicleNo && <div className="field-error">{wizardErrors.vehicleNo}</div>}
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Driver Name *</label>
            <input className="input" value={driverName} onChange={(e) => setDriverName(e.target.value)} />
            {wizardErrors.driverName && <div className="field-error">{wizardErrors.driverName}</div>}
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Driver Phone (10 digits)</label>
            <input
              className="input tabular"
              maxLength={10}
              value={driverPhone}
              onChange={(e) => setDriverPhone(e.target.value.replace(/\D/g, ''))}
              placeholder="9830012345"
            />
            {wizardErrors.driverPhone && <div className="field-error">{wizardErrors.driverPhone}</div>}
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Supplier Name *</label>
            <input className="input" value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
            {wizardErrors.supplierName && <div className="field-error">{wizardErrors.supplierName}</div>}
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Supplier GSTIN</label>
            <input
              className="input mono-id"
              maxLength={15}
              value={supplierGstin}
              onChange={(e) => setSupplierGstin(e.target.value.toUpperCase())}
              placeholder="19AAAAA0000A1Z5"
            />
            {wizardErrors.supplierGstin && <div className="field-error">{wizardErrors.supplierGstin}</div>}
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Supplier Invoice #</label>
            <input
              className="input mono-id"
              value={supplierInvoiceNo}
              onChange={(e) => setSupplierInvoiceNo(e.target.value.toUpperCase())}
              placeholder="INV-SUP-001"
            />
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>E-Way Bill #</label>
            <input
              className="input mono-id"
              value={ewayBillNo}
              onChange={(e) => setEwayBillNo(e.target.value.toUpperCase())}
              placeholder="EWB-..."
            />
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Expected Arrival *</label>
            <input className="input" type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
            {wizardErrors.expectedDate && <div className="field-error">{wizardErrors.expectedDate}</div>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', paddingTop: 12 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
              <input type="checkbox" checked={isBlindCount} onChange={(e) => setIsBlindCount(e.target.checked)} />
              Blind Count Mode
            </label>
            <div style={{ fontSize: 11, color: 'var(--pos-muted)', marginTop: 2 }}>
              Hide expected quantity from Godown Staff during counting.
            </div>
          </div>
        </div>

        {/* Supplier Invoice Photo Upload (Header/Invoice Section) */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label className="btn btn-outline" style={{ cursor: 'pointer', fontSize: 12 }}>
              <Upload size={14} /> {invoicePhotoUrl ? 'Replace Supplier Invoice Photo' : 'Upload Supplier Invoice Photo'}
              <input
                type="file"
                accept="image/*,.pdf"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const up = await crmApi.uploadMedia(token, f, 'TRUCK_INVOICE', 'draft');
                  setInvoicePhotoUrl(up.attachment.url);
                }}
              />
            </label>
            <span style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
              {invoicePhotoUrl ? (
                <a href={`${API_URL}${invoicePhotoUrl}`} target="_blank" rel="noreferrer">
                  Uploaded ✓ (Preview)
                </a>
              ) : (
                'JPG, PNG, or PDF (max 5 MB)'
              )}
            </span>
          </div>
          <button type="button" className="btn btn-outline" onClick={addWizardItem}>
            + Add SKU / Batch Row
          </button>
        </div>

        {/* Manifest SKU Rows */}
        {items.map((it, idx) => {
          const allocatedSum = Object.values(it.allocs).reduce((a: number, v: any) => a + Number(v || 0), 0);
          const diff = Number(it.totalLoadedQty || 0) - allocatedSum;
          const balanced = diff === 0 && Number(it.totalLoadedQty) > 0;
          return (
            <div key={idx} className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong style={{ fontSize: 12.5 }}>
                  Row #{idx + 1} · {it.totalLoadedQty || 0} {it.salesUnit}s ({it.unitWeightKg} kg each)
                </strong>
                {items.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: '2px 7px', fontSize: 11 }}
                    onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    title="Remove row"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Product SKU</label>
                  <select
                    className="select"
                    value={it.sku}
                    onChange={(e) => {
                      const p = products.find((x) => x.sku === e.target.value);
                      setItems((prev) =>
                        prev.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                sku: e.target.value,
                                productName: p?.name || e.target.value,
                                salesUnit: p?.salesUnit || 'Bag',
                                unitWeightKg: p?.unitWeightKg || 25,
                              }
                            : row
                        )
                      );
                    }}
                  >
                    {products.map((p) => (
                      <option key={p.sku} value={p.sku}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Batch No (optional)</label>
                  <input
                    className="input"
                    value={it.batchNo}
                    onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, batchNo: e.target.value } : r)))}
                    placeholder="B-101"
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Expiry (optional)</label>
                  <input
                    className="input"
                    type="date"
                    value={it.expiryDate}
                    onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r)))}
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Loaded Qty ({it.salesUnit}s)</label>
                  <input
                    className="input tabular"
                    type="number"
                    min="1"
                    value={it.totalLoadedQty}
                    onChange={(e) =>
                      setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, totalLoadedQty: Number(e.target.value) } : r)))
                    }
                  />
                </div>
                <div>
                  <label style={{ fontSize: 11, fontWeight: 700 }}>Unit Cost (₹)</label>
                  <input
                    className="input tabular"
                    type="number"
                    min="0"
                    placeholder="Enter cost"
                    value={it.unitCost}
                    onChange={(e) =>
                      setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unitCost: e.target.value } : r)))
                    }
                  />
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                {locations.map((loc) => (
                  <div key={loc.id} style={{ minWidth: 120 }}>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>{loc.code} Split</label>
                    <input
                      className="input tabular"
                      type="number"
                      min="0"
                      value={it.allocs[loc.id] ?? 0}
                      onChange={(e) =>
                        setItems((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, allocs: { ...r.allocs, [loc.id]: Number(e.target.value) } } : r
                          )
                        )
                      }
                    />
                  </div>
                ))}
                <div
                  className="tabular"
                  style={{
                    marginLeft: 'auto',
                    fontSize: 12.5,
                    fontWeight: 800,
                    color: balanced ? 'var(--pos-sage)' : 'var(--pos-due)',
                  }}
                >
                  Allocated: {allocatedSum} / {it.totalLoadedQty}{' '}
                  {balanced ? '✓ Balanced' : diff > 0 ? `(Remaining: ${diff} ${it.salesUnit}s)` : `(Over by ${Math.abs(diff)} ${it.salesUnit}s)`}
                </div>
              </div>
            </div>
          );
        })}
      </ModalCard>

      {/* Truck Detail & Reallocation Centered Modal */}
      <ModalCard
        open={Boolean(detailLoad)}
        onClose={() => setDetailLoad(null)}
        size="xl"
        title={detailLoad ? `${detailLoad.truckLoadId} · ${detailLoad.vehicleNo}` : 'Truck Detail'}
        codeBadge={detailLoad?.truckLoadId}
        statusPill={
          detailLoad ? (
            <span className={`pill ${(TRUCK_STATUS_META[detailLoad.status] || { badgeClass: 'badge-muted' }).badgeClass}`}>
              {(TRUCK_STATUS_META[detailLoad.status] || { label: detailLoad.status }).label}
            </span>
          ) : undefined
        }
        subtitle={
          detailLoad ? (
            <>
              {detailLoad.supplierName}
              {detailLoad.invoicePhotoUrl && (
                <> · <a href={`${API_URL}${detailLoad.invoicePhotoUrl}`} target="_blank" rel="noreferrer">View Invoice</a></>
              )}
            </>
          ) : undefined
        }
        icon={<Truck size={18} />}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            {detailLoad?.status === 'DRAFT' && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  await crmApi.dispatchTruckLoad(token, detailLoad.id);
                  showToast(`Dispatched ${detailLoad.truckLoadId}`);
                  await openDetail(detailLoad.id);
                  await loadData();
                }}
              >
                <Send size={14} /> Dispatch Now
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={() => setDetailLoad(null)}>
              Close
            </button>
          </div>
        }
      >
        {detailLoad && (
          <div className="modal-section-card" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, fontSize: 12 }}>
            <div><span style={{ color: 'var(--pos-muted)', display: 'block', fontSize: 10.5, fontWeight: 700 }}>DRIVER</span><strong>{detailLoad.driverName || '—'}</strong>{detailLoad.driverPhone ? ` · ${detailLoad.driverPhone}` : ''}</div>
            <div><span style={{ color: 'var(--pos-muted)', display: 'block', fontSize: 10.5, fontWeight: 700 }}>ETA</span><strong className="tabular">{fmtDateIn(detailLoad.expectedArrivalDate)}</strong></div>
            <div><span style={{ color: 'var(--pos-muted)', display: 'block', fontSize: 10.5, fontWeight: 700 }}>SUPPLIER INVOICE</span><strong className="mono-id">{detailLoad.supplierInvoiceNo || '—'}</strong></div>
            <div><span style={{ color: 'var(--pos-muted)', display: 'block', fontSize: 10.5, fontWeight: 700 }}>E-WAY BILL</span><strong className="mono-id">{detailLoad.ewayBillNo || '—'}</strong></div>
          </div>
        )}

        <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--pos-muted)', textTransform: 'uppercase' }}>
          All Stop Allocations ({(detailLoad?.allocations || []).length})
        </div>

        {(detailLoad?.allocations || []).map((a: any) => {
          const meta = TRUCK_STATUS_META[a.status] || { label: a.status, badgeClass: 'badge-muted' };
          const pendingQty = ['PLANNED', 'IN_TRANSIT', 'ARRIVED', 'UNLOADING', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED'].includes(a.status)
            ? a.plannedQty ?? 0
            : 0;
          const pendingLabel = a.status === 'ARRIVED' || a.status === 'UNLOADING' || a.status === 'COUNTED_BY_STAFF' ? 'Pending GRN' : 'In Transit';
          return (
            <div key={a.id} className="modal-section-card" style={{ display: 'grid', gap: 8, fontSize: 12.5 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong>
                  {a.godownName} ({a.godownCode}) — <span className="mono-id">{a.sku}</span> {a.batchNo ? `(${a.batchNo})` : ''}
                </strong>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {['PLANNED', 'IN_TRANSIT', 'ARRIVED'].includes(a.status) && (
                    <button
                      type="button"
                      className="btn btn-outline"
                      style={{ fontSize: 11.5, padding: '4px 10px' }}
                      onClick={() => {
                        setReallocItem(a);
                        setReallocFrom(a.godownId);
                        setReallocTo(locations.find((l) => l.id !== a.godownId)?.id || '');
                        setReallocQty('1');
                        setReallocReason('');
                      }}
                    >
                      <ArrowRightLeft size={13} /> Reallocate
                    </button>
                  )}
                  <span className={`pill ${meta.badgeClass}`}>{meta.label}</span>
                </div>
              </div>
              <div className="tabular" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                <span className="pill">Planned: {a.plannedQty}</span>
                <span className="pill badge-active">Good: {a.approvedGoodQty ?? a.staffGoodQty ?? 0}</span>
                <span className={`pill ${(a.approvedDamagedQty ?? a.staffDamagedQty ?? 0) > 0 ? 'badge-due' : ''}`}>
                  Damaged: {a.approvedDamagedQty ?? a.staffDamagedQty ?? 0}
                </span>
                <span className="pill">Short: {a.shortageQty ?? 0}</span>
                <span className="pill">Excess: {a.excessQty ?? 0}</span>
                {pendingQty > 0 && <span className="pill badge-packed">{pendingLabel}: {pendingQty}</span>}
              </div>
            </div>
          );
        })}
      </ModalCard>

      {/* Nested Reallocate Mid-Route ModalCard */}
      <ModalCard
        open={Boolean(reallocItem)}
        onClose={() => setReallocItem(null)}
        size="sm"
        title={`Reallocate ${reallocItem?.sku || ''} from ${reallocItem?.godownCode || ''}`}
        subtitle={`Move planned/arrived stock mid-route to another active godown`}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setReallocItem(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={async () => {
                if (!reallocItem || !detailLoad) return;
                try {
                  await crmApi.reallocateTruckLoad(token, detailLoad.id, {
                    truck_load_item_id: reallocItem.truckLoadItemId,
                    from_godown_id: reallocFrom,
                    to_godown_id: reallocTo,
                    moved_qty: Number(reallocQty),
                    reason: reallocReason,
                  });
                  setReallocItem(null);
                  showToast('Reallocated stock across hubs');
                  await openDetail(detailLoad.id);
                } catch (e: any) {
                  showToast(e?.message || 'Reallocation blocked', 'err');
                }
              }}
            >
              Confirm Reallocation
            </button>
          </div>
        }
      >
        {reallocItem && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Destination Godown *</label>
              <select className="select" value={reallocTo} onChange={(e) => setReallocTo(e.target.value)}>
                {locations
                  .filter((l) => l.id !== reallocFrom)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.code})
                    </option>
                  ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
                Qty to move (max {reallocItem.plannedQty}) *
              </label>
              <input
                className="input tabular"
                type="number"
                min="1"
                max={reallocItem.plannedQty}
                value={reallocQty}
                onChange={(e) => setReallocQty(e.target.value)}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
              <input
                className="input"
                value={reallocReason}
                onChange={(e) => setReallocReason(e.target.value)}
                placeholder="Reason for mid-route reallocation..."
              />
            </div>
          </div>
        )}
      </ModalCard>
    </div>
  );
}
