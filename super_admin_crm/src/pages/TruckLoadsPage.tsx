import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Plus, Send, Truck, Upload } from 'lucide-react';
import { API_URL, crmApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';

export function TruckLoadsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [loads, setLoads] = useState<any[]>([]);
  const [locations, setLocations] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 15;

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
  const [saving, setSaving] = useState(false);

  // Reallocation state inside detail drawer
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
        unitCost: 0,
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

  const handleCreateAndDispatch = async (dispatchNow: boolean) => {
    if (!vehicleNo.trim() || !driverName.trim() || !supplierName.trim() || items.length === 0) {
      showToast('Fill vehicle, driver, supplier, and at least one item row', 'err');
      return;
    }
    if (dispatchNow && !allItemsBalanced) {
      showToast('Every item row must have Planned Split equal to Total Loaded Qty before dispatch', 'err');
      return;
    }
    setSaving(true);
    try {
      const res = await crmApi.createTruckLoad(token, {
        vehicle_no: vehicleNo,
        driver_name: driverName,
        driver_phone: driverPhone || undefined,
        supplier_name: supplierName,
        supplier_gstin: supplierGstin || undefined,
        supplier_invoice_no: supplierInvoiceNo || undefined,
        eway_bill_no: ewayBillNo || undefined,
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
          batch_no: it.batchNo || '',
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

  const paged = loads.slice((page - 1) * pageSize, page * pageSize);
  const totalPages = Math.max(1, Math.ceil(loads.length / pageSize));

  return (
    <div className="stack" style={{ gap: 14 }}>
      {toast && (
        <div style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 1200, background: toast.type === 'err' ? '#B44332' : '#1A2E40', color: '#FFFFFF', padding: '10px 16px', borderRadius: 10, fontSize: 13, fontWeight: 600 }}>
          {toast.msg}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {['', 'DRAFT', 'IN_TRANSIT', 'PARTIALLY_RECEIVED', 'DISCREPANCY', 'REFUSED', 'COMPLETED'].map((st) => (
            <button
              key={st || 'ALL'}
              type="button"
              onClick={() => { setStatusFilter(st); setPage(1); }}
              style={{
                padding: '6px 12px',
                borderRadius: 999,
                fontSize: 11.5,
                fontWeight: 700,
                border: statusFilter === st ? '1px solid #1A2E40' : '1px solid var(--border)',
                background: statusFilter === st ? '#1A2E40' : 'var(--surface)',
                color: statusFilter === st ? '#FFFFFF' : 'var(--ink)',
                cursor: 'pointer',
              }}
            >
              {st ? st.replace(/_/g, ' ') : 'All Loads'}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setShowWizard(true);
            if (items.length === 0) addWizardItem();
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <Plus size={15} /> New Truck Load
        </button>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table className="inv-table">
            <thead>
              <tr>
                <th>TRUCK LOAD #</th>
                <th>VEHICLE &amp; DRIVER</th>
                <th>SUPPLIER &amp; INVOICE</th>
                <th>ETA</th>
                <th>STOPS</th>
                <th>STATUS</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((l) => (
                <tr key={l.id}>
                  <td>
                    <div style={{ fontWeight: 800 }}>{l.truckLoadId}</div>
                    {l.isBlindCount && <span className="pill badge-due" style={{ fontSize: 10 }}>Blind Count</span>}
                  </td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{l.vehicleNo}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{l.driverName}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{l.supplierName}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      {l.supplierInvoiceNo || '—'} {l.ewayBillNo ? `· E-Way ${l.ewayBillNo}` : ''}
                    </div>
                  </td>
                  <td style={{ fontSize: 12.5 }}>{l.expectedArrivalDate}</td>
                  <td>{(l.allocations || []).length} allocations</td>
                  <td><span className="pill">{l.status.replace(/_/g, ' ')}</span></td>
                  <td style={{ textAlign: 'right' }}>
                    <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '5px 10px' }} onClick={() => openDetail(l.id)}>
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                    No truck loads found. Click "+ New Truck Load" to create and dispatch a split supplier truck.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-card-footer">
          <span>Showing {paged.length} of {loads.length} truck loads</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>« Prev</button>
            <button type="button" className="btn btn-outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next »</button>
          </div>
        </div>
      </div>

      {/* Create & Dispatch Wizard Centered Modal */}
      {showWizard && (
        <ModalCard
          open={true}
          onClose={() => setShowWizard(false)}
          size="xl"
          title="New Split-Delivery Truck Load"
          subtitle="Multi-batch SKU support & exact godown split validation"
          icon={<Truck size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" disabled={saving} onClick={() => handleCreateAndDispatch(false)}>
                Save Draft
              </button>
              <button type="button" className="btn btn-primary" disabled={saving || !allItemsBalanced} onClick={() => handleCreateAndDispatch(true)}>
                <Send size={14} /> Dispatch Truck
              </button>
            </>
          }
        >
              <div className="card" style={{ padding: 14, display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Vehicle No *</label>
                  <input className="input" style={{ width: '100%' }} value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} placeholder="WB-02-AB-1234" />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Driver Name *</label>
                  <input className="input" style={{ width: '100%' }} value={driverName} onChange={(e) => setDriverName(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Driver Phone</label>
                  <input className="input" style={{ width: '100%' }} value={driverPhone} onChange={(e) => setDriverPhone(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Supplier Name *</label>
                  <input className="input" style={{ width: '100%' }} value={supplierName} onChange={(e) => setSupplierName(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Supplier GSTIN</label>
                  <input className="input" style={{ width: '100%' }} value={supplierGstin} onChange={(e) => setSupplierGstin(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Supplier Invoice #</label>
                  <input className="input" style={{ width: '100%' }} value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>E-Way Bill #</label>
                  <input className="input" style={{ width: '100%' }} value={ewayBillNo} onChange={(e) => setEwayBillNo(e.target.value)} />
                </div>
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Expected Arrival *</label>
                  <input className="input" type="date" style={{ width: '100%' }} value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
                  <input type="checkbox" id="blind-chk" checked={isBlindCount} onChange={(e) => setIsBlindCount(e.target.checked)} />
                  <label htmlFor="blind-chk" style={{ fontSize: 12, fontWeight: 700 }}>Blind Count Mode</label>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="btn btn-outline" style={{ cursor: 'pointer', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <Upload size={14} /> {invoicePhotoUrl ? 'Invoice Uploaded ✓' : 'Upload Supplier Invoice Photo'}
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
                <button type="button" className="btn btn-outline" onClick={addWizardItem}>+ Add SKU / Batch Row</button>
              </div>

              {items.map((it, idx) => {
                const allocatedSum = Object.values(it.allocs).reduce((a: number, v: any) => a + Number(v || 0), 0);
                const balanced = allocatedSum === Number(it.totalLoadedQty);
                return (
                  <div key={idx} className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 1fr 1fr', gap: 8 }}>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 700 }}>Product SKU</label>
                        <select
                          className="select"
                          style={{ width: '100%' }}
                          value={it.sku}
                          onChange={(e) => {
                            const p = products.find((x) => x.sku === e.target.value);
                            setItems((prev) =>
                              prev.map((row, i) =>
                                i === idx
                                  ? { ...row, sku: e.target.value, productName: p?.name || e.target.value, salesUnit: p?.salesUnit || 'Bag', unitWeightKg: p?.unitWeightKg || 25 }
                                  : row
                              )
                            );
                          }}
                        >
                          {products.map((p) => (
                            <option key={p.sku} value={p.sku}>{p.sku} — {p.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 700 }}>Batch No</label>
                        <input className="input" style={{ width: '100%' }} value={it.batchNo} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, batchNo: e.target.value } : r)))} placeholder="B-101" />
                      </div>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 700 }}>Expiry</label>
                        <input className="input" type="date" style={{ width: '100%' }} value={it.expiryDate} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, expiryDate: e.target.value } : r)))} />
                      </div>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 700 }}>Loaded Qty</label>
                        <input className="input" type="number" min="1" style={{ width: '100%' }} value={it.totalLoadedQty} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, totalLoadedQty: Number(e.target.value) } : r)))} />
                      </div>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 700 }}>Unit Cost (₹)</label>
                        <input className="input" type="number" min="0" style={{ width: '100%' }} value={it.unitCost} onChange={(e) => setItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unitCost: Number(e.target.value) } : r)))} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                      {locations.map((loc) => (
                        <div key={loc.id} style={{ minWidth: 130 }}>
                          <label style={{ fontSize: 11, fontWeight: 700 }}>{loc.code} Split</label>
                          <input
                            className="input"
                            type="number"
                            min="0"
                            style={{ width: '100%' }}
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
                      <div style={{ marginLeft: 'auto', fontSize: 12.5, fontWeight: 800, color: balanced ? '#2D6A3E' : '#B44332' }}>
                        Allocated: {allocatedSum} / {it.totalLoadedQty} {balanced ? '✓' : 'Mismatch'}
                      </div>
                    </div>
                  </div>
                );
              })}
        </ModalCard>
      )}

      {/* Truck Detail & Reallocation Centered Modal */}
      {detailLoad && (
        <ModalCard
          open={true}
          onClose={() => setDetailLoad(null)}
          size="xl"
          title={`${detailLoad.truckLoadId} · ${detailLoad.vehicleNo}`}
          subtitle={
            <>
              {detailLoad.supplierName} · Status: <strong>{detailLoad.status.replace(/_/g, ' ')}</strong>
              {detailLoad.invoicePhotoUrl && (
                <> · <a href={`${API_URL}${detailLoad.invoicePhotoUrl}`} target="_blank" rel="noreferrer">View Invoice</a></>
              )}
            </>
          }
          icon={<Truck size={18} />}
          footerRight={
            <>
              {detailLoad.status === 'DRAFT' && (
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
              <button type="button" className="btn btn-outline" onClick={() => setDetailLoad(null)}>Close</button>
            </>
          }
        >
              {(detailLoad.allocations || []).map((a: any) => {
                const inTransit = ['PLANNED', 'IN_TRANSIT', 'ARRIVED', 'UNLOADING', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED'].includes(a.status)
                  ? a.plannedQty ?? 0
                  : 0;
                return (
                  <div key={a.id} className="card" style={{ padding: 12, display: 'grid', gap: 6, fontSize: 12.5 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong>{a.godownName} ({a.godownCode}) — {a.sku} {a.batchNo ? `(${a.batchNo})` : ''}</strong>
                      <span className="pill">{a.status}</span>
                    </div>
                    <div style={{ fontVariantNumeric: 'tabular-nums', color: 'var(--muted)' }}>
                      Planned: <strong>{a.plannedQty}</strong> · Good: <strong>{a.approvedGoodQty ?? a.staffGoodQty ?? 0}</strong> · Damaged: <strong>{a.approvedDamagedQty ?? a.staffDamagedQty ?? 0}</strong> · Shortage: <strong>{a.shortageQty ?? 0}</strong> · Excess: <strong>{a.excessQty ?? 0}</strong> · In Transit: <strong>{inTransit}</strong>
                    </div>
                    {['PLANNED', 'IN_TRANSIT', 'ARRIVED'].includes(a.status) && (
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ justifySelf: 'start', fontSize: 11.5, padding: '4px 10px' }}
                        onClick={() => {
                          setReallocItem(a);
                          setReallocFrom(a.godownId);
                          setReallocTo(locations.find((l) => l.id !== a.godownId)?.id || '');
                          setReallocQty('1');
                          setReallocReason('');
                        }}
                      >
                        <ArrowRightLeft size={13} /> Reallocate Mid-Route
                      </button>
                    )}
                  </div>
                );
              })}

              {reallocItem && (
                <div className="card" style={{ padding: 14, display: 'grid', gap: 10, borderColor: '#1A2E40' }}>
                  <strong>Reallocate {reallocItem.sku} from {reallocItem.godownCode}</strong>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 2fr', gap: 8 }}>
                    <select className="select" value={reallocTo} onChange={(e) => setReallocTo(e.target.value)}>
                      {locations.filter((l) => l.id !== reallocFrom).map((l) => (
                        <option key={l.id} value={l.id}>To: {l.name} ({l.code})</option>
                      ))}
                    </select>
                    <input className="input" type="number" min="1" max={reallocItem.plannedQty} value={reallocQty} onChange={(e) => setReallocQty(e.target.value)} placeholder="Qty" />
                    <input className="input" value={reallocReason} onChange={(e) => setReallocReason(e.target.value)} placeholder="Reallocation reason *" />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={async () => {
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
                    <button type="button" className="btn btn-outline" onClick={() => setReallocItem(null)}>Cancel</button>
                  </div>
                </div>
              )}
        </ModalCard>
      )}
    </div>
  );
}
