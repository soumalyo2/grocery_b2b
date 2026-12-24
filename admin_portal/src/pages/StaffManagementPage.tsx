import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, Plus, Search, UserCheck, UserCog, UserX } from 'lucide-react';
import { adminApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';

function formatIstDate(raw?: string | null) {
  if (!raw) return 'Never';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function StaffManagementPage({
  token,
  location,
  refreshSignal,
}: {
  token: string;
  location: { id: string; name: string; code: string } | null;
  refreshSignal: number;
}) {
  const [subTab, setSubTab] = useState<'directory' | 'board'>('directory');
  const [staff, setStaff] = useState<any[]>([]);
  const [allocations, setAllocations] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<any | null>(null);
  const [formName, setFormName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formPassword, setFormPassword] = useState('Staff@123');
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [activityDrawer, setActivityDrawer] = useState<{ staff: any; tasks: any[]; revisions: any[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const [sRes, aRes] = await Promise.all([
        adminApi.getStaff(token, {
          isActive: statusFilter === 'all' ? undefined : statusFilter === 'active',
          search: search.trim() || undefined,
        }),
        adminApi.getAllocations(token),
      ]);
      setStaff(sRes.staff || []);
      setAllocations(aRes.allocations || []);
    } catch {
      // ignore
    }
  }, [token, statusFilter, search]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(staff.length / pageSize));
  const pagedStaff = useMemo(() => staff.slice((page - 1) * pageSize, page * pageSize), [staff, page]);

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingStaff) {
        await adminApi.updateStaff(token, editingStaff.id, {
          name: formName,
          phone: formPhone,
          password: formPassword.trim() || undefined,
        });
        setToast(`Updated ${formName}`);
      } else {
        await adminApi.createStaff(token, {
          name: formName,
          phone: formPhone,
          password: formPassword,
          godown_id: location?.id,
        });
        setToast(`Created Godown Staff account for ${formName}`);
      }
      setShowCreateModal(false);
      setEditingStaff(null);
      await load();
    } catch (err: any) {
      setToast(err?.message || 'Failed to save staff');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (s: any) => {
    try {
      await adminApi.setStaffStatus(token, s.id, !s.isActive);
      setToast(`${s.name} is now ${!s.isActive ? 'Active' : 'Inactive'}`);
      await load();
    } catch (err: any) {
      setToast(err?.message || 'Status update failed');
    }
  };

  const openActivity = async (s: any) => {
    try {
      const res = await adminApi.getStaffActivity(token, s.id);
      setActivityDrawer(res);
    } catch (err: any) {
      setToast(err?.message || 'Failed to load staff activity');
    }
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            background: '#1A2E40',
            color: '#FFFFFF',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toast}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'inline-flex', background: '#F3EDE4', border: '1px solid #DFD6C8', borderRadius: 10, padding: 3, gap: 4 }}>
          <button
            type="button"
            onClick={() => setSubTab('directory')}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 700,
              background: subTab === 'directory' ? '#1A2E40' : 'transparent',
              color: subTab === 'directory' ? '#FFFFFF' : '#3A322A',
            }}
          >
            Staff Directory ({staff.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('board')}
            style={{
              padding: '7px 14px',
              borderRadius: 8,
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 700,
              background: subTab === 'board' ? '#1A2E40' : 'transparent',
              color: subTab === 'board' ? '#FFFFFF' : '#3A322A',
            }}
          >
            Staff Task Board
          </button>
        </div>

        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setEditingStaff(null);
            setFormName('');
            setFormPhone('');
            setFormPassword('Staff@123');
            setShowCreateModal(true);
          }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <Plus size={15} /> Add Godown Staff
        </button>
      </div>

      {subTab === 'directory' && (
        <>
          <div className="card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 220px' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
              <input
                className="input"
                style={{ width: '100%', paddingLeft: 32 }}
                placeholder="Search name, phone, or staff code..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {(['all', 'active', 'inactive'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 999,
                  fontSize: 12,
                  fontWeight: 700,
                  border: statusFilter === st ? '1px solid #1A2E40' : '1px solid var(--pos-border)',
                  background: statusFilter === st ? '#1A2E40' : 'var(--pos-surface)',
                  color: statusFilter === st ? '#FFFFFF' : 'var(--pos-charcoal)',
                  cursor: 'pointer',
                }}
              >
                {st === 'all' ? 'All' : st === 'active' ? 'Active' : 'Inactive'}
              </button>
            ))}
          </div>

          <div className="table-card">
            <div className="table-scroll">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>STAFF CODE</th>
                    <th>NAME &amp; PHONE</th>
                    <th>STATUS</th>
                    <th style={{ textAlign: 'right' }}>ACTIVE TASKS</th>
                    <th style={{ textAlign: 'right' }}>COMPLETED GRNS</th>
                    <th style={{ textAlign: 'right' }}>ACCURACY</th>
                    <th>LAST ACTIVE</th>
                    <th style={{ textAlign: 'right' }}>ACTIONS</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedStaff.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <code style={{ fontWeight: 700, fontSize: 12 }}>{s.staffCode || '—'}</code>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{s.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{s.phone}</div>
                      </td>
                      <td>
                        <span className={`pill ${s.isActive ? 'badge-active' : 'badge-due'}`}>
                          {s.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{s.activeTasksCount}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{s.completedGrnsCount}</td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>{s.accuracyPct}%</td>
                      <td style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{formatIstDate(s.lastActiveAt)}</td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 9px' }} onClick={() => openActivity(s)}>
                            <History size={13} /> Activity
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ fontSize: 12, padding: '4px 9px' }}
                            onClick={() => {
                              setEditingStaff(s);
                              setFormName(s.name);
                              setFormPhone(s.phone);
                              setFormPassword('');
                              setShowCreateModal(true);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ fontSize: 12, padding: '4px 9px', color: s.isActive ? '#B44332' : '#2D6A3E' }}
                            onClick={() => handleToggleStatus(s)}
                          >
                            {s.isActive ? <UserX size={13} /> : <UserCheck size={13} />}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {pagedStaff.length === 0 && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                        No Godown Staff accounts found for {location?.name}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-card-footer">
              <span>Showing {pagedStaff.length} of {staff.length} staff</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>« Prev</button>
                <button type="button" className="btn btn-outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next »</button>
              </div>
            </div>
          </div>
        </>
      )}

      {subTab === 'board' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
          {staff.filter((s) => s.isActive).map((s) => {
            const myTasks = allocations.filter((a) => a.leadStaffId === s.id);
            return (
              <div key={s.id} className="card" style={{ padding: 14, display: 'grid', gap: 10, alignContent: 'start' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14 }}>{s.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>{s.staffCode} · {myTasks.length} tasks</div>
                  </div>
                  <span className="pill badge-active">{s.accuracyPct}% Acc</span>
                </div>
                {myTasks.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--pos-muted)', padding: '10px 0' }}>No tasks assigned</div>
                ) : (
                  <div style={{ display: 'grid', gap: 8 }}>
                    {myTasks.slice(0, 6).map((t) => (
                      <div key={t.id} style={{ padding: 10, borderRadius: 8, border: '1px solid var(--pos-border)', background: 'var(--pos-bg)', fontSize: 12 }}>
                        <div style={{ fontWeight: 700 }}>{t.productName} ({t.sku})</div>
                        <div style={{ color: 'var(--pos-muted)', marginTop: 2 }}>{t.truckLoadCode} · Status: <strong>{t.status}</strong></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Staff Modal */}
      {showCreateModal && (
        <ModalCard
          open={true}
          onClose={() => setShowCreateModal(false)}
          size="md"
          title={editingStaff ? 'Edit Godown Staff' : `Add Godown Staff (${location?.code})`}
          icon={<UserCog size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setShowCreateModal(false)}>Cancel</button>
              <button type="submit" form="staff-form" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Staff'}
              </button>
            </>
          }
        >
          <form id="staff-form" onSubmit={handleSaveStaff} style={{ display: 'grid', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Full Name *</label>
              <input className="input" style={{ width: '100%' }} value={formName} onChange={(e) => setFormName(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Mobile Phone *</label>
              <input className="input" style={{ width: '100%' }} value={formPhone} onChange={(e) => setFormPhone(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                {editingStaff ? 'New Password (optional)' : 'Initial Password *'}
              </label>
              <input className="input" type="password" style={{ width: '100%' }} value={formPassword} onChange={(e) => setFormPassword(e.target.value)} required={!editingStaff} />
            </div>
          </form>
        </ModalCard>
      )}

      {/* Activity Modal */}
      {activityDrawer && (
        <ModalCard
          open={true}
          onClose={() => setActivityDrawer(null)}
          size="lg"
          title={activityDrawer.staff.name}
          subtitle={`${activityDrawer.staff.staff_code} · Audit & Revisions`}
          icon={<History size={18} />}
          footerRight={<button type="button" className="btn btn-outline" onClick={() => setActivityDrawer(null)}>Close</button>}
        >
          <h4 style={{ margin: 0 }}>Recent Assigned Tasks ({activityDrawer.tasks.length})</h4>
          {activityDrawer.tasks.map((t) => (
            <div key={t.id} style={{ padding: 10, borderRadius: 8, border: '1px solid var(--pos-border)', fontSize: 12.5 }}>
              <strong>{t.truck_code}</strong> · {t.product_name} ({t.sku}) — <span className="pill">{t.status.replace(/_/g, ' ')}</span>
              {t.staff_good_qty !== null && (
                <div style={{ color: 'var(--pos-muted)', marginTop: 4 }}>
                  Submitted: {t.staff_good_qty} Good, {t.staff_damaged_qty} Damaged
                </div>
              )}
            </div>
          ))}
          <h4 style={{ margin: '8px 0 0' }}>Count Revisions ({activityDrawer.revisions.length})</h4>
          {activityDrawer.revisions.map((r) => (
            <div key={r.id} style={{ padding: 10, borderRadius: 8, border: '1px solid var(--pos-border)', fontSize: 12 }}>
              <strong>{r.action.replace(/_/g, ' ')}</strong> · {r.truck_code} ({r.sku}) · Good: {r.good_qty}, Damaged: {r.damaged_qty}
              {r.reason && <div style={{ color: 'var(--pos-muted)' }}>Reason: {r.reason}</div>}
            </div>
          ))}
        </ModalCard>
      )}
    </div>
  );
}
