import { useCallback, useEffect, useState } from 'react';
import { Camera, CheckCircle2, Eye, Play, Truck, Wifi, WifiOff } from 'lucide-react';
import { API_URL, staffPosApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import {
  compressImageToDataUrl,
  dataUrlToBlob,
  fmtDateIn,
  fmtDateTwoLine,
  RECEIVING_STATUS_LABELS,
} from '../utils/formatters';

const IDB_NAME = 'mi_staff_pos_receiving_db';
const IDB_STORE = 'offline_receiving';

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(IDB_STORE)) {
        req.result.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string, fallback: T): Promise<T> {
  try {
    const db = await openIdb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? fallback);
      req.onerror = () => resolve(fallback);
    });
  } catch {
    return fallback;
  }
}

async function idbSet(key: string, val: any): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(val, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export function TruckReceivingPage({
  token,
  godownId,
  refreshSignal,
}: {
  token: string;
  godownId: string;
  refreshSignal: number;
}) {
  const [subTab, setSubTab] = useState<'tasks' | 'history'>('tasks');
  const [allocations, setAllocations] = useState<any[]>([]);
  const [activeTask, setActiveTask] = useState<any | null>(null);
  const [historyDetail, setHistoryDetail] = useState<any | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [online, setOnline] = useState(navigator.onLine);
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'saved_offline' | 'submitted'>('idle');
  const [toast, setToast] = useState<string | null>(null);

  const [goodQty, setGoodQty] = useState('');
  const [damagedQty, setDamagedQty] = useState('0');
  const [weighbridgeKg, setWeighbridgeKg] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [histPage, setHistPage] = useState(1);
  const histPageSize = 15;

  const loadTasks = useCallback(async () => {
    try {
      const res = await staffPosApi.getAllocations(token);
      setAllocations(res.allocations || []);
    } catch {
      // keep existing when offline
    }
  }, [token]);

  const flushOfflineQueue = useCallback(async () => {
    const queue = await idbGet<any[]>('queue', []);
    if (queue.length === 0) return;

    setSyncState('syncing');
    const remaining: any[] = [];
    for (const item of queue) {
      try {
        const attachmentIds: string[] = [];
        for (const p of item.photos || []) {
          const up = await staffPosApi.uploadMedia(token, dataUrlToBlob(p), 'COUNT_EVIDENCE', item.allocationId, godownId);
          attachmentIds.push(up.attachment.id);
        }
        await staffPosApi.submitStaffCount(token, item.allocationId, {
          good_qty: item.goodQty,
          damaged_qty: item.damagedQty,
          weighbridge_weight_kg: item.weighbridgeKg || undefined,
          note: item.note || undefined,
          attachment_ids: attachmentIds,
          client_submission_id: item.clientSubmissionId,
        });
      } catch {
        remaining.push(item);
      }
    }
    await idbSet('queue', remaining);
    if (remaining.length === 0) {
      setSyncState('submitted');
      setToast('Offline count synced successfully');
      void loadTasks();
    } else {
      setSyncState('saved_offline');
    }
  }, [token, godownId, loadTasks]);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks, refreshSignal]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      void flushOfflineQueue();
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    if (navigator.onLine) void flushOfflineQueue();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const openTaskModal = async (t: any) => {
    setActiveTask(t);
    const drafts = await idbGet<Record<string, any>>('drafts', {});
    const d = drafts[t.id];
    if (d) {
      setGoodQty(d.goodQty ?? '');
      setDamagedQty(d.damagedQty ?? '0');
      setWeighbridgeKg(d.weighbridgeKg ?? '');
      setNote(d.note ?? '');
      setPhotos(d.photos ?? []);
    } else {
      setGoodQty(t.staffGoodQty !== null && t.staffGoodQty !== undefined ? String(t.staffGoodQty) : '');
      setDamagedQty(t.staffDamagedQty !== null && t.staffDamagedQty !== undefined ? String(t.staffDamagedQty) : '0');
      setWeighbridgeKg(t.weighbridgeWeightKg ? String(t.weighbridgeWeightKg) : '');
      setNote(t.staffNote || '');
      setPhotos([]);
    }
  };

  useEffect(() => {
    if (!activeTask) return;
    idbGet<Record<string, any>>('drafts', {}).then((drafts) => {
      drafts[activeTask.id] = { goodQty, damagedQty, weighbridgeKg, note, photos };
      void idbSet('drafts', drafts);
    });
  }, [activeTask, goodQty, damagedQty, weighbridgeKg, note, photos]);

  const handleStartUnloading = async (t: any) => {
    try {
      await staffPosApi.startUnloading(token, t.id);
      setToast('Unloading started');
      await loadTasks();
      await openTaskModal({ ...t, status: 'UNLOADING' });
    } catch (e: any) {
      setToast(e?.message || 'Failed to start unloading');
    }
  };

  const handleSubmitCount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTask) return;
    const good = Math.trunc(Number(goodQty));
    const dmg = Math.trunc(Number(damagedQty || 0));
    if (Number.isNaN(good) || good < 0 || Number.isNaN(dmg) || dmg < 0) {
      setToast('Enter valid non-negative Good and Damaged counts');
      return;
    }
    if (dmg > 0 && photos.length === 0) {
      setToast('Upload at least 1 photo when Damaged / Torn Count > 0');
      return;
    }
    if (activeTask.status === 'RECOUNT_REQUESTED' && !note.trim()) {
      setToast('Note is required when re-submitting a requested recount');
      return;
    }

    const clientSubmissionId = crypto.randomUUID ? crypto.randomUUID() : `sub-${activeTask.id}-${Date.now()}`;
    setSubmitting(true);

    const queueOffline = async () => {
      const queue = await idbGet<any[]>('queue', []);
      queue.push({
        allocationId: activeTask.id,
        goodQty: good,
        damagedQty: dmg,
        weighbridgeKg: weighbridgeKg ? Number(weighbridgeKg) : undefined,
        note: note.trim() || undefined,
        photos,
        clientSubmissionId,
      });
      await idbSet('queue', queue);
      setSyncState('saved_offline');
      setToast('Saved Offline — Will Sync When Online');
      setActiveTask(null);
    };

    if (!navigator.onLine) {
      await queueOffline();
      setSubmitting(false);
      return;
    }

    try {
      setSyncState('syncing');
      const attachmentIds: string[] = [];
      for (const p of photos) {
        const up = await staffPosApi.uploadMedia(token, dataUrlToBlob(p), 'COUNT_EVIDENCE', activeTask.id, godownId);
        attachmentIds.push(up.attachment.id);
      }
      await staffPosApi.submitStaffCount(token, activeTask.id, {
        good_qty: good,
        damaged_qty: dmg,
        weighbridge_weight_kg: weighbridgeKg ? Number(weighbridgeKg) : undefined,
        note: note.trim() || undefined,
        attachment_ids: attachmentIds,
        client_submission_id: clientSubmissionId,
      });
      const drafts = await idbGet<Record<string, any>>('drafts', {});
      delete drafts[activeTask.id];
      await idbSet('drafts', drafts);
      setSyncState('submitted');
      setToast('Count submitted for Hub Admin approval');
      setActiveTask(null);
      await loadTasks();
    } catch {
      await queueOffline();
    } finally {
      setSubmitting(false);
    }
  };

  const openTasks = allocations.filter((a) => ['ARRIVED', 'UNLOADING', 'RECOUNT_REQUESTED'].includes(a.status));
  const historyRows = allocations.filter((a) => ['COUNTED_BY_STAFF', 'RECEIVED', 'DISCREPANCY', 'REFUSED'].includes(a.status));
  const histPages = Math.max(1, Math.ceil(historyRows.length / histPageSize));
  const pagedHistory = historyRows.slice((histPage - 1) * histPageSize, histPage * histPageSize);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {toast && (
        <div style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 1200, background: '#1A2E40', color: '#FFFFFF', padding: '10px 16px', borderRadius: 10, fontSize: 13, fontWeight: 600 }}>
          {toast}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'inline-flex', gap: 16, borderBottom: '1px solid var(--pos-border)' }}>
          <button
            type="button"
            onClick={() => setSubTab('tasks')}
            style={{
              padding: '8px 4px',
              background: 'none',
              border: 'none',
              borderBottom: subTab === 'tasks' ? '2px solid #1A2E40' : '2px solid transparent',
              fontWeight: subTab === 'tasks' ? 800 : 600,
              color: subTab === 'tasks' ? 'var(--pos-charcoal)' : 'var(--pos-muted)',
              cursor: 'pointer',
            }}
          >
            My Tasks ({openTasks.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            style={{
              padding: '8px 4px',
              background: 'none',
              border: 'none',
              borderBottom: subTab === 'history' ? '2px solid #1A2E40' : '2px solid transparent',
              fontWeight: subTab === 'history' ? 800 : 600,
              color: subTab === 'history' ? 'var(--pos-charcoal)' : 'var(--pos-muted)',
              cursor: 'pointer',
            }}
          >
            Submission History ({historyRows.length})
          </button>
        </div>

        <span className="pill" style={{ background: online ? '#EAF0EB' : '#F9E8E5', color: online ? '#2D6A3E' : '#B44332', fontWeight: 700 }}>
          {online ? <Wifi size={13} /> : <WifiOff size={13} />}{' '}
          {syncState === 'saved_offline' ? 'Saved Offline — Will Sync When Online' : syncState === 'syncing' ? 'Syncing...' : online ? 'Online' : 'Offline Mode'}
        </span>
      </div>

      {subTab === 'tasks' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 12 }}>
          {openTasks.map((t) => (
            <div key={t.id} className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                <div>
                  <div className="mono-id" style={{ fontSize: 12, fontWeight: 700, color: '#4B6B88' }}>
                    {t.truckLoadCode} · {t.vehicleNo}
                  </div>
                  <div style={{ fontWeight: 800, fontSize: 15, marginTop: 2 }}>{t.productName}</div>
                  <div style={{ fontSize: 12, color: 'var(--pos-muted)', marginTop: 2 }}>
                    <span className="mono-id">{t.sku}</span> · {t.salesUnit} ({t.unitWeightKg} kg)
                    {t.batchNo ? ` · Batch ${t.batchNo}` : ''}
                    {t.expiryDate ? ` · Exp ${fmtDateIn(t.expiryDate)}` : ''}
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 4, justifyItems: 'end' }}>
                  <span className="pill">{RECEIVING_STATUS_LABELS[t.status] || t.status}</span>
                  {t.isBlindCount && <span className="pill" style={{ background: '#F9E8E5', color: '#B44332', fontWeight: 700 }}>Blind Count</span>}
                </div>
              </div>

              {t.status === 'RECOUNT_REQUESTED' && t.adminNote && (
                <div className="pill" style={{ background: '#FBF2E4', color: '#9A5D08', padding: '6px 10px', borderRadius: 8 }}>
                  Hub Admin Recount Note: {t.adminNote}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                {t.status === 'ARRIVED' && (
                  <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => handleStartUnloading(t)}>
                    <Play size={14} /> Start Unloading
                  </button>
                )}
                <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => void openTaskModal(t)}>
                  {t.status === 'UNLOADING' ? 'Continue Count' : 'Enter Count'}
                </button>
              </div>
            </div>
          ))}
          {openTasks.length === 0 && (
            <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--pos-muted)', gridColumn: '1 / -1' }}>
              No active truck unloading tasks assigned to you right now.
            </div>
          )}
        </div>
      )}

      {subTab === 'history' && (
        <div className="table-card">
          <div className="table-scroll">
            <table className="inv-table">
              <thead>
                <tr>
                  <th>SUBMITTED AT</th>
                  <th>TRUCK &amp; SKU</th>
                  <th style={{ textAlign: 'right' }}>GOOD / DAMAGED</th>
                  <th>STATUS</th>
                  <th style={{ textAlign: 'right' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {pagedHistory.map((h) => {
                  const dt = fmtDateTwoLine(h.countedAt || h.receivedAt);
                  return (
                    <tr key={h.id}>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        <div>{dt.date}</div>
                        <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{h.productName}</div>
                        <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                          <span className="mono-id">{h.truckLoadCode}</span> · <span className="mono-id">{h.sku}</span>
                        </div>
                      </td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>
                        {h.staffGoodQty ?? 0} Good / {h.staffDamagedQty ?? 0} Damaged
                      </td>
                      <td>
                        <span className="pill">
                          {h.status === 'COUNTED_BY_STAFF' ? 'Awaiting Hub Admin' : RECEIVING_STATUS_LABELS[h.status] || h.status}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => setHistoryDetail(h)}>
                          <Eye size={13} /> View
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {pagedHistory.length === 0 && (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', padding: 28, color: 'var(--pos-muted)' }}>
                      No submitted counts yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="table-card-footer">
            <span>Showing {pagedHistory.length} of {historyRows.length} submissions</span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className="btn btn-outline" disabled={histPage <= 1} onClick={() => setHistPage((p) => p - 1)}>« Prev</button>
              <button type="button" className="btn btn-outline" disabled={histPage >= histPages} onClick={() => setHistPage((p) => p + 1)}>Next »</button>
            </div>
          </div>
        </div>
      )}

      {/* Physical Counting ModalCard */}
      {activeTask && (
        <ModalCard
          open={true}
          onClose={() => setActiveTask(null)}
          size="lg"
          title={activeTask.productName}
          codeBadge={<span className="mono-id pill">{activeTask.truckLoadCode}</span>}
          statusPill={activeTask.isBlindCount ? <span className="pill" style={{ background: '#F9E8E5', color: '#B44332' }}>Blind Count</span> : undefined}
          subtitle={`${activeTask.sku} · ${activeTask.salesUnit} (${activeTask.unitWeightKg} kg)`}
          icon={<Truck size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setActiveTask(null)}>Cancel</button>
              <button type="submit" form="staff-count-form" className="btn btn-primary" disabled={submitting}>
                <CheckCircle2 size={14} /> {submitting ? 'Submitting...' : 'Submit Count for Hub Admin Approval'}
              </button>
            </>
          }
        >
          <form id="staff-count-form" onSubmit={handleSubmitCount} style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>
                  Good Count ({activeTask.salesUnit}) *
                </label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="1"
                  style={{ width: '100%', fontSize: 18, fontWeight: 800, padding: 10 }}
                  value={goodQty}
                  onChange={(e) => setGoodQty(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4, color: '#B44332' }}>
                  Damaged / Torn Count ({activeTask.salesUnit}) *
                </label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="1"
                  style={{ width: '100%', fontSize: 18, fontWeight: 800, padding: 10 }}
                  value={damagedQty}
                  onChange={(e) => setDamagedQty(e.target.value)}
                  required
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Weighbridge Weight (kg, optional)</label>
                <input className="input" type="number" step="0.01" style={{ width: '100%' }} value={weighbridgeKg} onChange={(e) => setWeighbridgeKg(e.target.value)} placeholder="e.g. 4950.5" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                  Note {activeTask.status === 'RECOUNT_REQUESTED' ? '*' : '(optional)'}
                </label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  required={activeTask.status === 'RECOUNT_REQUESTED'}
                  placeholder="Observations on bags or seal"
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                Photo Evidence {Number(damagedQty || 0) > 0 ? '(Required for damaged items)' : '(Optional)'}
              </label>
              <label className="btn btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <Camera size={14} /> Upload / Capture Photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  style={{ display: 'none' }}
                  onChange={async (e) => {
                    const files = Array.from(e.target.files || []).slice(0, 4);
                    const compressed = await Promise.all(files.map(compressImageToDataUrl));
                    setPhotos((prev) => [...prev, ...compressed].slice(0, 6));
                  }}
                />
              </label>
              {photos.length > 0 && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  {photos.map((p, idx) => (
                    <img key={idx} src={p} alt="Compressed" style={{ width: 70, height: 70, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--pos-border)' }} />
                  ))}
                </div>
              )}
            </div>
          </form>
        </ModalCard>
      )}

      {/* Submission History Detail ModalCard */}
      {historyDetail && (
        <ModalCard
          open={true}
          onClose={() => setHistoryDetail(null)}
          size="md"
          title={`${historyDetail.productName} (${historyDetail.sku})`}
          codeBadge={<span className="mono-id pill">{historyDetail.truckLoadCode}</span>}
          statusPill={<span className="pill">{RECEIVING_STATUS_LABELS[historyDetail.status] || historyDetail.status}</span>}
          footerRight={<button type="button" className="btn btn-outline" onClick={() => setHistoryDetail(null)}>Close</button>}
        >
          <div className="card" style={{ padding: 14, display: 'grid', gap: 6, fontSize: 13 }}>
            <div><strong>Submitted Good:</strong> {historyDetail.staffGoodQty ?? 0}</div>
            <div><strong>Submitted Damaged:</strong> {historyDetail.staffDamagedQty ?? 0}</div>
            {historyDetail.adminNote && <div><strong>Hub Admin Note:</strong> {historyDetail.adminNote}</div>}
          </div>
          {historyDetail.attachments && historyDetail.attachments.length > 0 && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {historyDetail.attachments.map((att: any) => (
                <button key={att.id} type="button" onClick={() => setLightboxUrl(`${API_URL}${att.url}`)} style={{ padding: 0, border: '1px solid var(--pos-border)', borderRadius: 8, overflow: 'hidden', cursor: 'pointer' }}>
                  <img src={`${API_URL}${att.url}`} alt="Evidence" style={{ width: 80, height: 80, objectFit: 'cover', display: 'block' }} />
                </button>
              ))}
            </div>
          )}
        </ModalCard>
      )}

      {lightboxUrl && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.84)', zIndex: 1300, display: 'grid', placeItems: 'center', padding: 24 }}
          onClick={() => setLightboxUrl(null)}
        >
          <img src={lightboxUrl} alt="Full Evidence" style={{ maxWidth: '92vw', maxHeight: '88vh', borderRadius: 10 }} />
        </div>
      )}
    </div>
  );
}
