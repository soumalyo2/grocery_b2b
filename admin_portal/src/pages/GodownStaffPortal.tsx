import { useCallback, useEffect, useState } from 'react';
import { Camera, CheckCircle2, ClipboardList, History, LogOut, Play, User, Wifi, WifiOff } from 'lucide-react';
import { adminApi } from '../services/api';

const DRAFT_KEY = 'mi_godown_staff_drafts_v1';
const QUEUE_KEY = 'mi_godown_staff_offline_queue_v1';

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}

export function GodownStaffPortal({
  token,
  user,
  onLogout,
}: {
  token: string;
  user: any;
  onLogout: () => void;
}) {
  const [tab, setTab] = useState<'tasks' | 'history' | 'profile'>('tasks');
  const [tasks, setTasks] = useState<any[]>([]);
  const [activeTask, setActiveTask] = useState<any | null>(null);
  const [online, setOnline] = useState<boolean>(navigator.onLine);
  const [syncState, setSyncState] = useState<'idle' | 'syncing' | 'saved_offline' | 'submitted'>('idle');
  const [toast, setToast] = useState<string | null>(null);

  const [goodQty, setGoodQty] = useState('');
  const [damagedQty, setDamagedQty] = useState('0');
  const [weighbridgeKg, setWeighbridgeKg] = useState('');
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const loadTasks = useCallback(async () => {
    try {
      const res = await adminApi.getAllocations(token);
      setTasks(res.allocations || []);
    } catch {
      // keep cached if offline
    }
  }, [token]);

  const flushOfflineQueue = useCallback(async () => {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return;
    const queue: any[] = JSON.parse(raw);
    if (queue.length === 0) return;

    setSyncState('syncing');
    const remaining: any[] = [];
    for (const item of queue) {
      try {
        const attachmentIds: string[] = [];
        for (const dataUrl of item.photos || []) {
          const up = await adminApi.uploadMedia(token, dataUrlToBlob(dataUrl), 'COUNT_EVIDENCE', item.allocationId, user.locationId);
          attachmentIds.push(up.attachment.id);
        }
        await adminApi.submitStaffCount(token, item.allocationId, {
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
    localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
    if (remaining.length === 0) {
      setSyncState('submitted');
      setToast('Offline counts synced successfully');
      void loadTasks();
    } else {
      setSyncState('saved_offline');
    }
  }, [token, user.locationId, loadTasks]);

  useEffect(() => {
    void loadTasks();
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
  }, [loadTasks, flushOfflineQueue]);

  const openTask = (t: any) => {
    setActiveTask(t);
    const drafts = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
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

  // Persist draft locally on every edit
  useEffect(() => {
    if (!activeTask) return;
    const drafts = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
    drafts[activeTask.id] = { goodQty, damagedQty, weighbridgeKg, note, photos };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
  }, [activeTask, goodQty, damagedQty, weighbridgeKg, note, photos]);

  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const compressed = await Promise.all(files.slice(0, 4).map(compressImageToDataUrl));
    setPhotos((prev) => [...prev, ...compressed].slice(0, 6));
  };

  const handleStartUnloading = async (t: any) => {
    try {
      await adminApi.startUnloading(token, t.id);
      setToast('Unloading started');
      await loadTasks();
      setActiveTask({ ...t, status: 'UNLOADING' });
    } catch (e: any) {
      setToast(e?.message || 'Could not start unloading');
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

    const clientSubmissionId = `sub-${activeTask.id}-${Date.now()}`;
    setSubmitting(true);

    if (!navigator.onLine) {
      const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      queue.push({
        allocationId: activeTask.id,
        goodQty: good,
        damagedQty: dmg,
        weighbridgeKg: weighbridgeKg ? Number(weighbridgeKg) : undefined,
        note,
        photos,
        clientSubmissionId,
      });
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
      setSyncState('saved_offline');
      setToast('Saved Offline — Will Sync When Online');
      setSubmitting(false);
      setActiveTask(null);
      return;
    }

    try {
      setSyncState('syncing');
      const attachmentIds: string[] = [];
      for (const p of photos) {
        const up = await adminApi.uploadMedia(token, dataUrlToBlob(p), 'COUNT_EVIDENCE', activeTask.id, user.locationId);
        attachmentIds.push(up.attachment.id);
      }
      await adminApi.submitStaffCount(token, activeTask.id, {
        good_qty: good,
        damaged_qty: dmg,
        weighbridge_weight_kg: weighbridgeKg ? Number(weighbridgeKg) : undefined,
        note: note.trim() || undefined,
        attachment_ids: attachmentIds,
        client_submission_id: clientSubmissionId,
      });
      const drafts = JSON.parse(localStorage.getItem(DRAFT_KEY) || '{}');
      delete drafts[activeTask.id];
      localStorage.setItem(DRAFT_KEY, JSON.stringify(drafts));
      setSyncState('submitted');
      setToast('Physical count submitted');
      setActiveTask(null);
      await loadTasks();
    } catch {
      const queue = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      queue.push({
        allocationId: activeTask.id,
        goodQty: good,
        damagedQty: dmg,
        weighbridgeKg: weighbridgeKg ? Number(weighbridgeKg) : undefined,
        note,
        photos,
        clientSubmissionId,
      });
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
      setSyncState('saved_offline');
      setToast('Network dropped — Saved Offline, will auto-sync');
    } finally {
      setSubmitting(false);
    }
  };

  const myOpenTasks = tasks.filter((t) => ['ARRIVED', 'UNLOADING', 'RECOUNT_REQUESTED'].includes(t.status));
  const myHistory = tasks.filter((t) => ['COUNTED_BY_STAFF', 'RECEIVED', 'DISCREPANCY', 'REFUSED'].includes(t.status));

  return (
    <div style={{ minHeight: '100vh', background: 'var(--pos-bg)', color: 'var(--pos-charcoal)', display: 'flex', flexDirection: 'column' }}>
      {/* Mobile/Tablet Header */}
      <header style={{ background: '#1A2E40', color: '#FFFFFF', padding: '14px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 16 }}>Godown Receiving</div>
          <div style={{ fontSize: 12, color: '#CBD5E1' }}>
            {user.name} ({user.staffCode || 'Staff'}) · {user.locationName || 'Hub'}
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="pill" style={{ background: online ? '#2D6A3E' : '#B44332', color: '#FFFFFF', fontSize: 11 }}>
            {online ? <Wifi size={12} /> : <WifiOff size={12} />} {online ? 'Online' : 'Offline'}
          </span>
          <button type="button" onClick={onLogout} style={{ background: 'rgba(255,255,255,0.12)', border: 'none', color: '#FFFFFF', borderRadius: 8, padding: '6px 10px', cursor: 'pointer' }}>
            <LogOut size={15} />
          </button>
        </div>
      </header>

      {syncState === 'saved_offline' && (
        <div style={{ background: '#FEF7E7', borderBottom: '1px solid #F3D8A0', color: '#9A5D08', padding: '8px 16px', fontSize: 12.5, fontWeight: 700 }}>
          Saved Offline — Will Sync When Online
        </div>
      )}
      {toast && (
        <div style={{ background: '#1A2E40', color: '#FFFFFF', padding: '8px 16px', fontSize: 12.5, fontWeight: 600 }}>
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main style={{ flex: 1, padding: 16, maxWidth: 680, width: '100%', margin: '0 auto', paddingBottom: 80 }}>
        {tab === 'tasks' && !activeTask && (
          <div className="stack" style={{ gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>My Assigned Tasks ({myOpenTasks.length})</h3>
            {myOpenTasks.length === 0 ? (
              <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--pos-muted)' }}>
                No unloading tasks assigned right now.
              </div>
            ) : (
              myOpenTasks.map((t) => (
                <div key={t.id} className="card" style={{ padding: 16, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 15 }}>{t.productName}</div>
                      <div style={{ fontSize: 12.5, color: 'var(--pos-muted)' }}>
                        {t.truckLoadCode} · {t.vehicleNo} · SKU: {t.sku}
                      </div>
                      {t.batchNo && <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>Batch: {t.batchNo}</div>}
                    </div>
                    <div style={{ display: 'grid', gap: 4, justifyItems: 'end' }}>
                      <span className="pill badge-preparing">{t.status.replace(/_/g, ' ')}</span>
                      {t.isBlindCount && <span className="pill badge-due">Blind Count</span>}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {t.status === 'ARRIVED' && (
                      <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => handleStartUnloading(t)}>
                        <Play size={14} /> Start Unloading
                      </button>
                    )}
                    <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={() => openTask(t)}>
                      Enter Physical Count
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'tasks' && activeTask && (
          <form onSubmit={handleSubmitCount} className="card" style={{ padding: 18, display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: 16 }}>{activeTask.productName}</div>
                <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                  {activeTask.truckLoadCode} · {activeTask.sku}
                </div>
              </div>
              {activeTask.isBlindCount && <span className="pill badge-due">Blind Count</span>}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 800, marginBottom: 6 }}>Good Count ({activeTask.salesUnit}) *</label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  style={{ width: '100%', fontSize: 20, padding: '12px', fontWeight: 800 }}
                  value={goodQty}
                  onChange={(e) => setGoodQty(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 800, marginBottom: 6, color: '#B44332' }}>
                  Damaged / Torn ({activeTask.salesUnit}) *
                </label>
                <input
                  className="input"
                  type="number"
                  min="0"
                  step="1"
                  inputMode="numeric"
                  style={{ width: '100%', fontSize: 20, padding: '12px', fontWeight: 800 }}
                  value={damagedQty}
                  onChange={(e) => setDamagedQty(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Weighbridge Weight (kg, optional)</label>
              <input className="input" type="number" step="0.01" style={{ width: '100%' }} value={weighbridgeKg} onChange={(e) => setWeighbridgeKg(e.target.value)} placeholder="e.g. 4950.5" />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>Evidence Photos (compressed automatically)</label>
              <label className="btn btn-outline" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <Camera size={15} /> Capture / Upload Photo
                <input type="file" accept="image/*" capture="environment" multiple style={{ display: 'none' }} onChange={handlePhotoPick} />
              </label>
              {photos.length > 0 && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  {photos.map((p, idx) => (
                    <img key={idx} src={p} alt="Compressed" style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--pos-border)' }} />
                  ))}
                </div>
              )}
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 4 }}>Unloading Note (optional)</label>
              <input className="input" style={{ width: '100%' }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Any torn bags or seal observation" />
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn btn-outline" style={{ flex: 1 }} onClick={() => setActiveTask(null)}>Back</button>
              <button type="submit" className="btn btn-primary" style={{ flex: 2 }} disabled={submitting}>
                <CheckCircle2 size={15} /> {submitting ? 'Submitting...' : 'Submit Physical Count'}
              </button>
            </div>
          </form>
        )}

        {tab === 'history' && (
          <div className="stack" style={{ gap: 10 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Submission History ({myHistory.length})</h3>
            {myHistory.map((t) => (
              <div key={t.id} className="card" style={{ padding: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{t.productName} ({t.sku})</div>
                  <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                    {t.truckLoadCode} · Good: {t.staffGoodQty ?? 0}, Damaged: {t.staffDamagedQty ?? 0}
                  </div>
                </div>
                <span className="pill badge-active">{t.status.replace(/_/g, ' ')}</span>
              </div>
            ))}
          </div>
        )}

        {tab === 'profile' && (
          <div className="card" style={{ padding: 18, display: 'grid', gap: 10 }}>
            <h3 style={{ margin: 0 }}>My Profile</h3>
            <div><strong>Name:</strong> {user.name}</div>
            <div><strong>Staff Code:</strong> {user.staffCode || '—'}</div>
            <div><strong>Phone:</strong> {user.phone}</div>
            <div><strong>Assigned Hub:</strong> {user.locationName || user.locationId}</div>
          </div>
        )}
      </main>

      {/* Touch Bottom Navigation */}
      <nav
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          right: 0,
          background: 'var(--pos-surface)',
          borderTop: '1px solid var(--pos-border)',
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          padding: '8px 12px',
        }}
      >
        {[
          { id: 'tasks', label: 'My Tasks', icon: <ClipboardList size={18} /> },
          { id: 'history', label: 'Submission History', icon: <History size={18} /> },
          { id: 'profile', label: 'My Profile', icon: <User size={18} /> },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveTask(null);
              setTab(item.id as any);
            }}
            style={{
              background: 'none',
              border: 'none',
              color: tab === item.id ? '#1A2E40' : 'var(--pos-muted)',
              fontWeight: tab === item.id ? 800 : 600,
              fontSize: 12,
              display: 'grid',
              justifyItems: 'center',
              gap: 3,
              cursor: 'pointer',
            }}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
