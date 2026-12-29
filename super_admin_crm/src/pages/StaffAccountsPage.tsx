import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Edit3,
  IdCard,
  KeyRound,
  Plus,
  Search,
  UserCheck,
  UserX,
} from 'lucide-react';
import { crmApi } from '../services/api';
import { ZoneHeader } from '../components/FourZoneUI';
import { ModalCard } from '../components/ModalCard';
import { stripNameSuffix } from '../utils/formatters';

interface StaffRecord {
  id: string;
  staffCode: string | null;
  name: string;
  phone: string;
  email: string | null;
  locationId: string;
  locationCode: string;
  locationName: string;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  posBillCount: number;
}

interface HubSummary {
  id: string;
  code: string;
  name: string;
  hubAdminName: string | null;
  activeCount: number;
  inactiveCount: number;
}

function fmtIndianDateTime(iso: string | null): string {
  if (!iso) return 'Never';
  const normalized = iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return 'Never';
  const datePart = d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  const timePart = d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart} · ${timePart.toUpperCase()}`;
}

export function StaffAccountsPage({
  token,
  refreshSignal,
  locationFilter,
}: {
  token: string;
  refreshSignal: number;
  locationFilter: string;
}) {
  const [staff, setStaff] = useState<StaffRecord[]>([]);
  const [hubs, setHubs] = useState<HubSummary[]>([]);
  const [kpis, setKpis] = useState({ totalStaff: 0, activeLogins: 0, resetPending: 0, inactive: 0 });
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [search, setSearch] = useState('');

  // Create Staff Modal
  const [showCreate, setShowCreate] = useState(false);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cLocationId, setCLocationId] = useState('');
  const [cPasswordMode, setCPasswordMode] = useState<'generate' | 'manual'>('generate');
  const [cManualPassword, setCManualPassword] = useState('');
  const [cMustChange, setCMustChange] = useState(true);
  const [cError, setCError] = useState<string | null>(null);
  const [cSaving, setCSaving] = useState(false);
  const [createdCreds, setCreatedCreds] = useState<{
    staffCode: string;
    name: string;
    phone: string;
    temporaryPassword: string;
    locationName: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Edit / Reassign Modal
  const [editTarget, setEditTarget] = useState<StaffRecord | null>(null);
  const [eName, setEName] = useState('');
  const [ePhone, setEPhone] = useState('');
  const [eEmail, setEEmail] = useState('');
  const [eLocationId, setELocationId] = useState('');
  const [eReason, setEReason] = useState('');
  const [eError, setEError] = useState<string | null>(null);
  const [eSaving, setESaving] = useState(false);

  // Reset Password Modal
  const [resetTarget, setResetTarget] = useState<StaffRecord | null>(null);
  const [resetResult, setResetResult] = useState<{
    staffCode: string;
    name: string;
    phone: string;
    temporaryPassword: string;
  } | null>(null);
  const [resetSaving, setResetSaving] = useState(false);
  const [copiedReset, setCopiedReset] = useState(false);

  // Deactivate / Reactivate Modal
  const [statusTarget, setStatusTarget] = useState<StaffRecord | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusSaving, setStatusSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await crmApi.getStaff(token, {
        locationId: locationFilter || undefined,
        status: statusFilter,
        q: search.trim() || undefined,
      });
      setStaff(res.staff || []);
      setHubs(res.hubs || []);
      setKpis(res.kpis || { totalStaff: 0, activeLogins: 0, resetPending: 0, inactive: 0 });
    } finally {
      setLoading(false);
    }
  }, [token, locationFilter, statusFilter, search, refreshSignal]);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreateModal = (defaultHubId?: string) => {
    setCName('');
    setCPhone('');
    setCEmail('');
    setCLocationId(defaultHubId || locationFilter || hubs[0]?.id || 'loc_howrah');
    setCPasswordMode('generate');
    setCManualPassword('');
    setCMustChange(true);
    setCError(null);
    setCreatedCreds(null);
    setCopiedCreds(false);
    setShowCreate(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCError(null);
    if (!cName.trim()) {
      setCError('Staff name is required');
      return;
    }
    const cleanPhone = cPhone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setCError('Enter a valid 10-digit Indian mobile number starting with 6–9');
      return;
    }
    if (cEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cEmail.trim())) {
      setCError('Enter a valid email address');
      return;
    }
    if (cPasswordMode === 'manual' && cManualPassword.trim().length < 8) {
      setCError('Manual password must be at least 8 characters');
      return;
    }
    setCSaving(true);
    try {
      const res = await crmApi.createStaff(token, {
        name: cName.trim(),
        phone: cleanPhone,
        email: cEmail.trim() || undefined,
        locationId: cLocationId,
        passwordMode: cPasswordMode,
        password: cPasswordMode === 'manual' ? cManualPassword.trim() : undefined,
        mustChangePassword: cMustChange,
      });
      setCreatedCreds({
        staffCode: res.staff.staffCode,
        name: res.staff.name,
        phone: res.staff.phone,
        temporaryPassword: res.temporaryPassword,
        locationName: res.staff.locationName,
      });
      await load();
    } catch (err: any) {
      setCError(err?.message || 'Failed to create staff account');
    } finally {
      setCSaving(false);
    }
  };

  const openEditModal = (s: StaffRecord) => {
    setEditTarget(s);
    setEName(stripNameSuffix(s.name));
    setEPhone(s.phone);
    setEEmail(s.email || '');
    setELocationId(s.locationId);
    setEReason('');
    setEError(null);
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setEError(null);
    const hubChanged = eLocationId !== editTarget.locationId;
    if (hubChanged && eReason.trim().length < 5) {
      setEError('Audit reason (at least 5 characters) is required when reassigning hub');
      return;
    }
    setESaving(true);
    try {
      await crmApi.updateStaff(token, editTarget.id, {
        name: eName.trim(),
        phone: ePhone.trim(),
        email: eEmail.trim() || null,
        locationId: eLocationId,
        auditReason: hubChanged ? eReason.trim() : undefined,
      });
      setEditTarget(null);
      await load();
    } catch (err: any) {
      setEError(err?.message || 'Failed to update staff account');
    } finally {
      setESaving(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetTarget) return;
    setResetSaving(true);
    try {
      const res = await crmApi.resetStaffPassword(token, resetTarget.id);
      setResetResult(res);
      setCopiedReset(false);
      await load();
    } finally {
      setResetSaving(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!statusTarget) return;
    setStatusSaving(true);
    try {
      await crmApi.setStaffStatus(token, statusTarget.id, !statusTarget.isActive, statusReason.trim() || undefined);
      setStatusTarget(null);
      setStatusReason('');
      await load();
    } finally {
      setStatusSaving(false);
    }
  };

  const isLastActiveInHub = (s: StaffRecord) => {
    if (!s.isActive) return false;
    const hub = hubs.find((h) => h.id === s.locationId);
    return (hub?.activeCount ?? 0) <= 1;
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <ZoneHeader
        icon={IdCard}
        title="Staff Accounts"
        subtitle="Manage counter POS & godown staff logins grouped under their respective hubs."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => openCreateModal()}>
            <Plus size={14} /> Create Staff
          </button>
        }
      />

      <div className="kpi-grid-4">
        <div className="kpi-card">
          <div className="kpi-label">TOTAL STAFF</div>
          <div className="kpi-value tabular">{kpis.totalStaff}</div>
          <div className="kpi-sub">Across selected scope</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">ACTIVE LOGINS</div>
          <div className="kpi-value tabular" style={{ color: 'var(--pos-sage)' }}>{kpis.activeLogins}</div>
          <div className="kpi-sub">Authorized for staff_pos</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">RESET PENDING</div>
          <div className="kpi-value tabular" style={{ color: kpis.resetPending > 0 ? 'var(--pos-ochre)' : undefined }}>
            {kpis.resetPending}
          </div>
          <div className="kpi-sub">Awaiting first-login password change</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">INACTIVE</div>
          <div className="kpi-value tabular" style={{ color: kpis.inactive > 0 ? 'var(--pos-due)' : undefined }}>
            {kpis.inactive}
          </div>
          <div className="kpi-sub">Deactivated &amp; session-revoked</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card" style={{ padding: '12px 16px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: 420 }}>
          <Search size={14} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
          <input
            className="input"
            style={{ width: '100%', paddingLeft: 34 }}
            placeholder="Search by name, STF- code, phone, or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="period-pills">
          {(['all', 'active', 'inactive'] as const).map((st) => (
            <button
              key={st}
              type="button"
              className={`period-pill ${statusFilter === st ? 'active' : ''}`}
              onClick={() => setStatusFilter(st)}
            >
              {st === 'all' ? 'All' : st === 'active' ? 'Active' : 'Inactive'}
            </button>
          ))}
        </div>
      </div>

      {/* Hub-Grouped Sections */}
      {loading && hubs.length === 0 ? (
        <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--pos-muted)' }}>
          Loading staff accounts...
        </div>
      ) : (
        hubs.map((hub) => {
          const hubStaff = staff.filter((s) => s.locationId === hub.id);
          return (
            <div key={hub.id} className="table-card">
              <div
                style={{
                  padding: '14px 18px',
                  borderBottom: '1px solid var(--pos-border)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <h3 style={{ fontSize: 15.5, fontWeight: 800, margin: 0 }}>{hub.name}</h3>
                  <span className="pill mono-id badge-packed">{hub.code}</span>
                  <span style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                    Hub Admin: <strong>{hub.hubAdminName ? stripNameSuffix(hub.hubAdminName) : 'Unassigned'}</strong>
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="pill badge-active tabular">
                    {hub.activeCount} Active · {hub.inactiveCount} Inactive
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ padding: '5px 10px', fontSize: 12 }}
                    onClick={() => openCreateModal(hub.id)}
                  >
                    <Plus size={13} /> Add Staff to {hub.code}
                  </button>
                </div>
              </div>

              {hubStaff.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--pos-muted)', fontSize: 13 }}>
                  No staff accounts match the current filters in {hub.name}.{' '}
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ marginLeft: 8, padding: '4px 10px', fontSize: 12 }}
                    onClick={() => openCreateModal(hub.id)}
                  >
                    + Add Staff to {hub.name}
                  </button>
                </div>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Staff Code</th>
                        <th>Name</th>
                        <th>Phone</th>
                        <th>Email</th>
                        <th>Last Login</th>
                        <th>Status</th>
                        <th className="num-col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hubStaff.map((s) => (
                        <tr key={s.id}>
                          <td className="mono-id" style={{ fontWeight: 700 }}>{s.staffCode || '—'}</td>
                          <td style={{ fontWeight: 700 }}>{stripNameSuffix(s.name)}</td>
                          <td className="tabular">{s.phone}</td>
                          <td style={{ color: s.email ? 'inherit' : 'var(--pos-muted)' }}>{s.email || '—'}</td>
                          <td className="tabular" style={{ fontSize: 12, color: s.lastLoginAt ? 'inherit' : 'var(--pos-muted)' }}>
                            {fmtIndianDateTime(s.lastLoginAt)}
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <span className={`pill ${s.isActive ? 'badge-active' : 'badge-due'}`}>
                                {s.isActive ? 'Active' : 'Inactive'}
                              </span>
                              {s.isActive && s.mustChangePassword && (
                                <span className="pill badge-preparing">Reset Due</span>
                              )}
                            </div>
                          </td>
                          <td className="num-col">
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ padding: '4px 9px', fontSize: 11.5 }}
                                onClick={() => openEditModal(s)}
                              >
                                <Edit3 size={12} /> Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ padding: '4px 9px', fontSize: 11.5 }}
                                onClick={() => {
                                  setResetTarget(s);
                                  setResetResult(null);
                                }}
                              >
                                <KeyRound size={12} /> Reset Password
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{
                                  padding: '4px 9px',
                                  fontSize: 11.5,
                                  color: s.isActive ? 'var(--pos-due)' : 'var(--pos-sage)',
                                }}
                                onClick={() => {
                                  setStatusTarget(s);
                                  setStatusReason('');
                                }}
                              >
                                {s.isActive ? <UserX size={12} /> : <UserCheck size={12} />}
                                {s.isActive ? 'Deactivate' : 'Reactivate'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })
      )}

      {/* Create Staff Modal */}
      <ModalCard
        open={showCreate}
        onClose={() => setShowCreate(false)}
        size="md"
        icon={<IdCard size={18} />}
        title={createdCreds ? 'Staff Credentials Issued' : 'Create Staff Account'}
        subtitle={
          createdCreds
            ? 'Copy these credentials now — the temporary password will not be shown again.'
            : 'Creates a hub-scoped Godown Staff login for staff_pos.'
        }
        footerRight={
          createdCreds ? (
            <button type="button" className="btn btn-primary" onClick={() => setShowCreate(false)}>
              Done
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-outline" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button type="submit" form="create-staff-form" className="btn btn-primary" disabled={cSaving}>
                {cSaving ? 'Creating...' : 'Create Staff'}
              </button>
            </div>
          )
        }
      >
        {createdCreds ? (
          <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ fontSize: 13 }}>
              <strong>{createdCreds.name}</strong> assigned to <strong>{createdCreds.locationName}</strong>
            </div>
            <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
              <div>Staff Code: <strong className="mono-id">{createdCreds.staffCode}</strong></div>
              <div>Phone: <strong className="tabular">{createdCreds.phone}</strong></div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>Temporary Password:</span>
                <code className="mono-id" style={{ fontSize: 15, fontWeight: 700, padding: '4px 10px', borderRadius: 6, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
                  {createdCreds.temporaryPassword}
                </code>
              </div>
            </div>
            <div>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const text = `M. I. Traders Staff POS\nStaff Code: ${createdCreds.staffCode}\nPhone: ${createdCreds.phone}\nPassword: ${createdCreds.temporaryPassword}\nHub: ${createdCreds.locationName}`;
                  navigator.clipboard?.writeText(text);
                  setCopiedCreds(true);
                }}
              >
                {copiedCreds ? <Check size={14} /> : <Copy size={14} />}
                {copiedCreds ? 'Copied Credentials' : 'Copy Credentials'}
              </button>
            </div>
          </div>
        ) : (
          <form id="create-staff-form" onSubmit={handleCreateSubmit} noValidate style={{ display: 'grid', gap: 12 }}>
            {cError && <div style={{ color: 'var(--pos-due)', fontSize: 12.5, fontWeight: 600 }}>{cError}</div>}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Full Name *</label>
                <input className="input" style={{ width: '100%' }} value={cName} onChange={(e) => setCName(e.target.value)} placeholder="e.g. Anupam Ghosh" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Mobile Number (10 digits) *</label>
                <input className="input tabular" style={{ width: '100%' }} maxLength={10} value={cPhone} onChange={(e) => setCPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="98xxxxxxxx" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Email (Optional)</label>
                <input className="input" type="email" style={{ width: '100%' }} value={cEmail} onChange={(e) => setCEmail(e.target.value)} placeholder="staff@mitraders.in" />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Assigned Hub *</label>
                <select className="select" style={{ width: '100%' }} value={cLocationId} onChange={(e) => setCLocationId(e.target.value)}>
                  {hubs.map((h) => (
                    <option key={h.id} value={h.id}>{h.name} ({h.code})</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="modal-section-card" style={{ display: 'grid', gap: 8 }}>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Password Setup</label>
              <div style={{ display: 'flex', gap: 16 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                  <input type="radio" checked={cPasswordMode === 'generate'} onChange={() => setCPasswordMode('generate')} />
                  Generate one-time temporary password
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5 }}>
                  <input type="radio" checked={cPasswordMode === 'manual'} onChange={() => setCPasswordMode('manual')} />
                  Set manual password
                </label>
              </div>
              {cPasswordMode === 'manual' && (
                <input
                  className="input"
                  type="password"
                  placeholder="Min 8 characters"
                  value={cManualPassword}
                  onChange={(e) => setCManualPassword(e.target.value)}
                />
              )}
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
                <input type="checkbox" checked={cMustChange} onChange={(e) => setCMustChange(e.target.checked)} />
                Require password change on first login
              </label>
            </div>
          </form>
        )}
      </ModalCard>

      {/* Edit / Reassign Hub Modal */}
      <ModalCard
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        size="md"
        title="Edit / Reassign Staff"
        subtitle={editTarget ? `${editTarget.staffCode || ''} · ${stripNameSuffix(editTarget.name)}` : ''}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setEditTarget(null)}>Cancel</button>
            <button type="submit" form="edit-staff-form" className="btn btn-primary" disabled={eSaving}>
              {eSaving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        }
      >
        <form id="edit-staff-form" onSubmit={handleEditSubmit} noValidate style={{ display: 'grid', gap: 12 }}>
          {eError && <div style={{ color: 'var(--pos-due)', fontSize: 12.5, fontWeight: 600 }}>{eError}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Full Name *</label>
              <input className="input" style={{ width: '100%' }} value={eName} onChange={(e) => setEName(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Mobile Number *</label>
              <input className="input tabular" style={{ width: '100%' }} maxLength={10} value={ePhone} onChange={(e) => setEPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Email (Optional)</label>
              <input className="input" type="email" style={{ width: '100%' }} value={eEmail} onChange={(e) => setEEmail(e.target.value)} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Assigned Hub *</label>
              <select className="select" style={{ width: '100%' }} value={eLocationId} onChange={(e) => setELocationId(e.target.value)}>
                {hubs.map((h) => (
                  <option key={h.id} value={h.id}>{h.name} ({h.code})</option>
                ))}
              </select>
            </div>
          </div>
          {editTarget && eLocationId !== editTarget.locationId && (
            <div className="modal-section-card" style={{ display: 'grid', gap: 8, borderColor: 'rgba(200, 146, 65, 0.5)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--pos-ochre)', fontWeight: 700 }}>
                <AlertTriangle size={15} /> Reassigning hub immediately terminates active POS sessions on the old hub.
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason (min 5 chars) *</label>
                <input className="input" style={{ width: '100%' }} value={eReason} onChange={(e) => setEReason(e.target.value)} placeholder="e.g. Transferred to cover Howrah counter shift" />
              </div>
            </div>
          )}
        </form>
      </ModalCard>

      {/* Reset Password Modal */}
      <ModalCard
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        size="sm"
        title="Reset Staff Password"
        subtitle={resetTarget ? `${stripNameSuffix(resetTarget.name)} · ${resetTarget.staffCode || resetTarget.phone}` : ''}
        footerRight={
          resetResult ? (
            <button type="button" className="btn btn-primary" onClick={() => setResetTarget(null)}>Done</button>
          ) : (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-outline" onClick={() => setResetTarget(null)}>Cancel</button>
              <button type="button" className="btn btn-primary" disabled={resetSaving} onClick={handleResetPassword}>
                {resetSaving ? 'Resetting...' : 'Generate Temp Password'}
              </button>
            </div>
          )
        }
      >
        {resetResult ? (
          <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ fontSize: 12.5 }}>One-time temporary password (active sessions revoked):</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <code className="mono-id" style={{ fontSize: 15, fontWeight: 700, padding: '6px 12px', borderRadius: 6, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
                {resetResult.temporaryPassword}
              </code>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  navigator.clipboard?.writeText(resetResult.temporaryPassword);
                  setCopiedReset(true);
                }}
              >
                {copiedReset ? <Check size={14} /> : <Copy size={14} />}
                {copiedReset ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 13, color: 'var(--pos-muted)' }}>
            This will generate a new one-time temporary password, require a password change on next login, and immediately sign out any active POS session.
          </div>
        )}
      </ModalCard>

      {/* Deactivate / Reactivate Modal */}
      <ModalCard
        open={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        size="sm"
        title={statusTarget?.isActive ? 'Deactivate Staff Account' : 'Reactivate Staff Account'}
        subtitle={statusTarget ? `${stripNameSuffix(statusTarget.name)} · ${statusTarget.locationName}` : ''}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setStatusTarget(null)}>Cancel</button>
            <button
              type="button"
              className={`btn ${statusTarget?.isActive ? 'btn-danger' : 'btn-primary'}`}
              disabled={statusSaving}
              onClick={handleToggleStatus}
            >
              {statusSaving ? 'Updating...' : statusTarget?.isActive ? 'Deactivate & Revoke' : 'Reactivate'}
            </button>
          </div>
        }
      >
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 13, color: 'var(--pos-muted)' }}>
            {statusTarget?.isActive
              ? 'Deactivating immediately revokes active POS sessions and blocks sign-in.'
              : 'Reactivating restores POS sign-in access for this staff member.'}
          </div>
          {statusTarget && isLastActiveInHub(statusTarget) && (
            <div className="modal-section-card" style={{ borderColor: 'rgba(200, 146, 65, 0.5)', color: 'var(--pos-ochre)', fontSize: 12.5, fontWeight: 600 }}>
              Note: This is currently the last active staff member for {statusTarget.locationName}.
            </div>
          )}
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason (Optional)</label>
            <input className="input" style={{ width: '100%' }} value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="e.g. Shift ended / left company" />
          </div>
        </div>
      </ModalCard>
    </div>
  );
}
