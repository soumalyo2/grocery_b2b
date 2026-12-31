import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Eye, EyeOff, KeyRound, MapPin, Plus, ShieldCheck, UserCog, X } from 'lucide-react';
import { crmApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { TablePagination } from '../components/TablePagination';
import { ZoneHeader } from '../components/FourZoneUI';
import { fmtDateIn, fmtInrPaise, stripNameSuffix } from '../utils/formatters';

function isWbPincode(pin: string): boolean {
  const n = Number(pin);
  return /^\d{6}$/.test(pin) && n >= 700001 && n <= 743999;
}

export function LocationsPage({
  token,
  refreshSignal,
  onOpenStaffForHub,
  onOpenWarehouseMap,
}: {
  token: string;
  refreshSignal: number;
  onOpenStaffForHub?: (locationId: string) => void;
  onOpenWarehouseMap?: (locationId: string) => void;
}) {
  const [locations, setLocations] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [staffCountsByHub, setStaffCountsByHub] = useState<Record<string, number>>({});

  const [showBranchModal, setShowBranchModal] = useState(false);
  const [bCode, setBCode] = useState('');
  const [bName, setBName] = useState('');
  const [bAddress, setBAddress] = useState('');
  const [bCity, setBCity] = useState('Kolkata');
  const [bPincode, setBPincode] = useState('700001');

  const [showPinModal, setShowPinModal] = useState(false);
  const [pincode, setPincode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [pinLoc, setPinLoc] = useState('loc_kolkata');
  const [extraRupees, setExtraRupees] = useState('0');
  const [err, setErr] = useState<string | null>(null);

  const [deactivateTarget, setDeactivateTarget] = useState<any | null>(null);

  const load = useCallback(() => {
    crmApi.getLocations(token).then((r) => setLocations(r.locations || []));
    crmApi.getBranches(token).then((r) => setBranches(r.branches || [])).catch(() => {});
    crmApi.getStaff(token).then((stRes) => {
      if (stRes?.hubs) {
        const map: Record<string, number> = {};
        stRes.hubs.forEach((h: any) => {
          map[h.id] = h.activeCount || 0;
        });
        setStaffCountsByHub(map);
      }
    }).catch(() => {});
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const pinOwnerMap = useMemo(() => {
    const map = new Map<string, string[]>();
    locations.forEach((loc) => {
      (loc.pincodes || []).forEach((p: any) => {
        const arr = map.get(p.pincode) || [];
        arr.push(loc.name);
        map.set(p.pincode, arr);
      });
    });
    return map;
  }, [locations]);

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await crmApi.createBranch(token, {
        code: bCode.trim().toUpperCase(),
        name: bName.trim(),
        address: bAddress.trim(),
        city: bCity.trim(),
        pincode: bPincode.trim(),
      });
      setBCode('');
      setBName('');
      setBAddress('');
      setShowBranchModal(false);
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handleAssignGodownBranch = async (locationId: string, branchId: string) => {
    await crmApi.assignLocationBranch(token, locationId, branchId || null);
    load();
  };

  const confirmToggleLocation = async () => {
    if (!deactivateTarget) return;
    await crmApi.setLocationStatus(token, deactivateTarget.id, !deactivateTarget.isActive);
    setDeactivateTarget(null);
    load();
  };

  const handleAddPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!/^\d{6}$/.test(pincode.trim())) {
      setErr('Enter a valid 6-digit pincode');
      return;
    }
    try {
      await crmApi.addPincode(token, {
        pincode: pincode.trim(),
        areaName: areaName.trim(),
        locationId: pinLoc,
        extraChargePaise: Math.round(Number(extraRupees || 0) * 100),
      });
      setPincode('');
      setAreaName('');
      setExtraRupees('0');
      setShowPinModal(false);
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <ZoneHeader
        icon={MapPin}
        title="Branches, Godowns & Serviceable Pincodes"
        subtitle="Manage branch-to-godown hierarchy, Hub Admin assignments, and serviceable delivery pincodes."
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => { setErr(null); setShowPinModal(true); }}>
              <Plus size={14} /> Add Serviceable Pincode
            </button>
            <button type="button" className="btn btn-primary" onClick={() => { setErr(null); setShowBranchModal(true); }}>
              <Plus size={14} /> Create Branch
            </button>
          </div>
        }
      />

      {/* Branch -> Multi-Godown Hierarchy */}
      <div className="card" style={{ padding: '16px 18px' }}>
        <h3 style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Branch → Multi-Godown Hierarchy</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
          {branches.map((br) => (
            <div key={br.id} className="modal-section-card" style={{ display: 'grid', gap: 4 }}>
              <div style={{ fontWeight: 800 }}>
                {br.name} <span className="mono-id" style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>({br.code})</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                {br.address}, {br.city} - {br.pincode}
              </div>
              <div style={{ fontSize: 12.5, marginTop: 4 }}>
                <strong>Godowns ({br.godowns?.length || 0}):</strong>{' '}
                {(br.godowns || []).map((g: any) => g.name).join(', ') || 'None assigned'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Godown Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16 }}>
        {locations.map((loc) => (
          <div key={loc.id} className="card" style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
              <div>
                <h3 style={{ fontSize: 16.5, fontWeight: 800 }}>{loc.name}</h3>
                <div style={{ fontSize: 12, color: 'var(--pos-muted)', marginTop: 2 }}>{loc.address}</div>
              </div>
                <span className={`pill ${loc.isActive ? 'badge-active' : 'badge-due'}`}>
                  {loc.isActive ? 'Active' : 'Inactive'}
                </span>
              </div>
              {onOpenWarehouseMap && (
                <div>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: 11.5, padding: '4px 10px' }}
                    onClick={() => onOpenWarehouseMap(loc.id)}
                  >
                    View on Map →
                  </button>
                </div>
              )}

            <div style={{ fontSize: 12.5, display: 'grid', gap: 6 }}>
              <div><strong>Total Bookings:</strong> <span className="tabular">{loc.metrics?.totalBookings ?? 0}</span></div>
              <div><strong>Inventory Value:</strong> <span className="tabular">{fmtInrPaise(loc.metrics?.inventoryValuePaise ?? 0)}</span></div>
              <div>
                <strong>Assigned Hub Admin:</strong>{' '}
                {(loc.assignedAdmins || []).map((a: any) => `${stripNameSuffix(a.name)} (${a.phone})`).join(', ') || 'None'}
              </div>
              <div>
                <strong>POS Staff:</strong>{' '}
                <button
                  type="button"
                  onClick={() => onOpenStaffForHub?.(loc.id)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    color: 'var(--pos-steel)',
                    fontWeight: 700,
                    fontSize: 12.5,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                  }}
                >
                  {staffCountsByHub[loc.id] ?? 0} active →
                </button>
              </div>
              <div>
                <strong style={{ display: 'block', marginBottom: 4 }}>Serviceable Pincodes:</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {(loc.pincodes || []).map((p: any) => {
                    const outOfRange = !isWbPincode(p.pincode);
                    const dupCount = (pinOwnerMap.get(p.pincode) || []).length > 1;
                    return (
                      <span
                        key={p.id || p.pincode}
                        className={`pill mono-id ${outOfRange || dupCount ? 'badge-preparing' : ''}`}
                        title={`${p.areaName || 'Serviceable area'}${p.extraChargePaise ? ` · +${fmtInrPaise(p.extraChargePaise)}` : ''}${
                          outOfRange ? ' · ⚠ Outside WB 700xxx–743xxx range' : ''
                        }${dupCount ? ' · ⚠ Assigned to multiple godowns' : ''}`}
                        style={{ fontSize: 11 }}
                      >
                        {(outOfRange || dupCount) && <AlertTriangle size={11} />}
                        {p.pincode}
                        {p.id && (
                          <button
                            type="button"
                            onClick={async () => {
                              await crmApi.deletePincode(token, p.id);
                              load();
                            }}
                            style={{ border: 'none', background: 'none', color: 'inherit', cursor: 'pointer', display: 'inline-flex', padding: 0, marginLeft: 2 }}
                            title={`Remove pincode ${p.pincode}`}
                          >
                            <X size={11} />
                          </button>
                        )}
                      </span>
                    );
                  })}
                  {(loc.pincodes || []).length === 0 && <span style={{ color: 'var(--pos-muted)' }}>None configured</span>}
                </div>
              </div>
            </div>

            <div style={{ marginTop: 'auto', paddingTop: 10, borderTop: '1px solid var(--pos-border)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="select"
                style={{ flex: 1, minWidth: 160 }}
                value={loc.branchId || loc.branch_id || ''}
                onChange={(e) => void handleAssignGodownBranch(loc.id, e.target.value)}
              >
                <option value="">Unassigned Branch</option>
                {branches.map((br) => (
                  <option key={br.id} value={br.id}>
                    {br.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={`btn ${loc.isActive ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => setDeactivateTarget(loc)}
              >
                {loc.isActive ? 'Deactivate Godown' : 'Activate Godown'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Create Branch ModalCard */}
      <ModalCard
        open={showBranchModal}
        onClose={() => setShowBranchModal(false)}
        size="md"
        title="Create New Branch"
        subtitle="Branches group 2–3 godowns under unified POS & financial reporting."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setShowBranchModal(false)}>Cancel</button>
            <button type="submit" form="create-branch-form" className="btn btn-primary">Create Branch</button>
          </div>
        }
      >
        <form id="create-branch-form" onSubmit={handleCreateBranch} style={{ display: 'grid', gap: 10 }}>
          {err && <div className="field-error">{err}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Branch Code *</label>
              <input className="input mono-id" placeholder="BR-KOL-02" value={bCode} onChange={(e) => setBCode(e.target.value)} required />
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Branch Name *</label>
              <input className="input" placeholder="e.g., Howrah Wholesale Branch" value={bName} onChange={(e) => setBName(e.target.value)} required />
            </div>
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Street Address *</label>
            <input className="input" placeholder="Full branch address" value={bAddress} onChange={(e) => setBAddress(e.target.value)} required />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>City *</label>
              <input className="input" value={bCity} onChange={(e) => setBCity(e.target.value)} required />
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Pincode *</label>
              <input className="input tabular" maxLength={6} value={bPincode} onChange={(e) => setBPincode(e.target.value)} required />
            </div>
          </div>
        </form>
      </ModalCard>

      {/* Add Serviceable Pincode ModalCard */}
      <ModalCard
        open={showPinModal}
        onClose={() => setShowPinModal(false)}
        size="md"
        title="Add Serviceable Pincode"
        subtitle="Assign a 6-digit pincode to a fulfilling godown."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setShowPinModal(false)}>Cancel</button>
            <button type="submit" form="add-pin-form" className="btn btn-primary">Add Pincode</button>
          </div>
        }
      >
        <form id="add-pin-form" onSubmit={handleAddPin} style={{ display: 'grid', gap: 10 }}>
          {err && <div className="field-error">{err}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>6-Digit Pincode *</label>
              <input className="input mono-id" maxLength={6} placeholder="700001" value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} required />
              {pincode.length === 6 && !isWbPincode(pincode) && (
                <div style={{ fontSize: 11, color: '#9A6D27', marginTop: 3 }}>
                  ⚠ Outside standard West Bengal range (700001–743999)
                </div>
              )}
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Assigned Godown *</label>
              <select className="select" value={pinLoc} onChange={(e) => setPinLoc(e.target.value)}>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Delivery Area Name *</label>
              <input className="input" placeholder="e.g., Barasat / Shyambazar" value={areaName} onChange={(e) => setAreaName(e.target.value)} required />
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Delivery Fee Extra (₹)</label>
              <input className="input tabular" type="number" min="0" value={extraRupees} onChange={(e) => setExtraRupees(e.target.value)} />
            </div>
          </div>
        </form>
      </ModalCard>

      {/* Deactivate / Activate Confirmation ModalCard */}
      <ModalCard
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        size="sm"
        title={deactivateTarget?.isActive ? `Deactivate ${deactivateTarget?.name}?` : `Activate ${deactivateTarget?.name}?`}
        subtitle={
          deactivateTarget?.isActive
            ? 'Deactivating a godown hides it from new Customer App orders. Existing bookings and in-transit trucks remain accessible.'
            : 'Re-enables this godown for Customer App orders and dispatches.'
        }
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setDeactivateTarget(null)}>Cancel</button>
            <button
              type="button"
              className={`btn ${deactivateTarget?.isActive ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => void confirmToggleLocation()}
            >
              {deactivateTarget?.isActive ? 'Confirm Deactivate' : 'Confirm Activate'}
            </button>
          </div>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--pos-muted)' }}>
          Total historical bookings: <strong>{deactivateTarget?.metrics?.totalBookings ?? 0}</strong>
        </div>
      </ModalCard>
    </div>
  );
}

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let out = 'MI#';
  for (let i = 0; i < 8; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

export function AdminsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [admins, setAdmins] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState(() => generateTempPassword());
  const [showPwd, setShowPwd] = useState(false);
  const [locationId, setLocationId] = useState('loc_kolkata');
  const [error, setError] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<any | null>(null);
  const [resetPwd, setResetPwd] = useState('');
  const [resetDonePwd, setResetDonePwd] = useState<string | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  const [toggleTarget, setToggleTarget] = useState<any | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const load = useCallback(() => {
    crmApi.getAdmins(token).then((r) => setAdmins(r.admins || []));
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanPhone = phone.replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('Enter a valid 10-digit Indian mobile number.');
      return;
    }
    if (password.trim().length < 6) {
      setError('Temporary password must be at least 6 characters.');
      return;
    }
    try {
      await crmApi.createAdmin(token, { name: name.trim(), phone: cleanPhone, password: password.trim(), locationId });
      setName('');
      setPhone('');
      setPassword(generateTempPassword());
      setShowCreateModal(false);
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const confirmToggleActive = async () => {
    if (!toggleTarget) return;
    setActionError(null);
    try {
      await crmApi.updateAdmin(token, toggleTarget.id, { isActive: !toggleTarget.isActive });
      setToggleTarget(null);
      load();
    } catch (err: any) {
      setActionError(err.message || 'Action blocked');
    }
  };

  const confirmResetPass = async () => {
    if (!resetTarget || resetPwd.trim().length < 6) return;
    setActionError(null);
    try {
      await crmApi.resetAdminPassword(token, resetTarget.id, resetPwd.trim());
      setResetDonePwd(resetPwd.trim());
    } catch (err: any) {
      setActionError(err.message || 'Failed to reset password');
    }
  };

  const paged = useMemo(() => admins.slice((page - 1) * limit, page * limit), [admins, page, limit]);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={UserCog}
        title="Admin Accounts"
        subtitle="Manage Hub Admin accounts, assigned godowns, and one-time password resets."
        actions={
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setError(null);
              setPassword(generateTempPassword());
              setShowCreateModal(true);
            }}
          >
            <Plus size={15} /> Create Hub Admin
          </button>
        }
      />

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Admin Code</th>
                <th>Name</th>
                <th>Phone</th>
                <th>Assigned Godown</th>
                <th>Last Active</th>
                <th>Status</th>
                <th className="num-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((a) => (
                <tr key={a.id}>
                  <td className="mono-id" style={{ fontWeight: 700 }}>{a.adminCode || '—'}</td>
                  <td style={{ fontWeight: 700 }}>{stripNameSuffix(a.name)}</td>
                  <td className="tabular">{a.phone}</td>
                  <td>{a.locationName || a.locationId}</td>
                  <td className="tabular" style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                    {fmtDateIn(a.lastActiveAt || a.createdAt)}
                  </td>
                  <td>
                    <span className={`pill ${a.isActive ? 'badge-active' : 'badge-due'}`}>
                      {a.isActive ? 'Active' : 'Deactivated'}
                    </span>
                  </td>
                  <td className="num-col">
                    <div style={{ display: 'inline-flex', gap: 8 }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => {
                          setActionError(null);
                          setToggleTarget(a);
                        }}
                      >
                        {a.isActive ? 'Deactivate' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={() => {
                          setActionError(null);
                          setResetDonePwd(null);
                          setCopiedPwd(false);
                          setResetPwd(generateTempPassword());
                          setResetTarget(a);
                        }}
                      >
                        <KeyRound size={13} /> Reset Password
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <TablePagination total={admins.length} page={page} limit={limit} onPageChange={setPage} onLimitChange={setLimit} itemLabel="admins" />
      </div>

      {/* Create Hub Admin ModalCard */}
      <ModalCard
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        size="md"
        title="Create Hub Admin"
        subtitle="Creates a godown-scoped Hub Admin with a one-time temporary password."
        icon={<ShieldCheck size={18} />}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setShowCreateModal(false)}>Cancel</button>
            <button type="submit" form="create-admin-form" className="btn btn-primary">Create Hub Admin</button>
          </div>
        }
      >
        <form id="create-admin-form" onSubmit={handleCreate} style={{ display: 'grid', gap: 12 }}>
          {error && <div className="field-error">{error}</div>}
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Full Name *</label>
            <input className="input" placeholder="e.g., Anirban Roy" value={name} onChange={(e) => setName(e.target.value)} required />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>10-Digit Phone *</label>
              <input className="input tabular" maxLength={10} placeholder="9830012345" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, ''))} required />
            </div>
            <div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Assigned Godown *</label>
              <select className="select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="loc_kolkata">Kolkata Central</option>
                <option value="loc_howrah">Howrah Hub</option>
                <option value="loc_n24p">North 24 Parganas</option>
              </select>
            </div>
          </div>
          <div>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Temporary Password (min 6 chars) *</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <div style={{ position: 'relative', flex: 1 }}>
                <input
                  className="input mono-id"
                  type={showPwd ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  style={{ position: 'absolute', right: 8, top: 8, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--pos-muted)' }}
                >
                  {showPwd ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <button type="button" className="btn btn-outline" onClick={() => setPassword(generateTempPassword())}>
                Generate
              </button>
            </div>
          </div>
        </form>
      </ModalCard>

      {/* Reset Password ModalCard */}
      <ModalCard
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        size="sm"
        title={`Reset Password — ${stripNameSuffix(resetTarget?.name)}`}
        codeBadge={resetTarget?.adminCode}
        subtitle="Generates a one-time temporary password and revokes active sessions."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setResetTarget(null)}>
              {resetDonePwd ? 'Done' : 'Cancel'}
            </button>
            {!resetDonePwd && (
              <button type="button" className="btn btn-primary" onClick={() => void confirmResetPass()}>
                Confirm Reset
              </button>
            )}
          </div>
        }
      >
        {actionError && <div className="field-error">{actionError}</div>}
        {resetDonePwd ? (
          <div className="modal-section-card" style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--pos-sage)' }}>
              Temporary password set! Share it securely with the Hub Admin:
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <code className="mono-id" style={{ fontSize: 15, fontWeight: 800 }}>{resetDonePwd}</code>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(resetDonePwd);
                  setCopiedPwd(true);
                }}
              >
                {copiedPwd ? <Check size={13} /> : <Copy size={13} />}
                {copiedPwd ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            <label style={{ fontSize: 11.5, fontWeight: 700 }}>Temporary Password (min 6 chars)</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input mono-id" value={resetPwd} onChange={(e) => setResetPwd(e.target.value)} />
              <button type="button" className="btn btn-outline" onClick={() => setResetPwd(generateTempPassword())}>
                Generate
              </button>
            </div>
          </div>
        )}
      </ModalCard>

      {/* Deactivate / Activate Confirmation ModalCard */}
      {(() => {
        const isBlockedLastAdmin = Boolean(
          toggleTarget?.isActive &&
            admins.filter((a) => a.locationId === toggleTarget.locationId && a.isActive && a.id !== toggleTarget.id).length === 0
        );
        return (
          <ModalCard
            open={Boolean(toggleTarget)}
            onClose={() => setToggleTarget(null)}
            size="sm"
            title={toggleTarget?.isActive ? `Deactivate ${stripNameSuffix(toggleTarget?.name)}?` : `Activate ${stripNameSuffix(toggleTarget?.name)}?`}
            codeBadge={toggleTarget?.adminCode}
            subtitle={`Assigned Hub: ${toggleTarget?.locationName || toggleTarget?.locationId}`}
            footerRight={
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="btn btn-outline" onClick={() => setToggleTarget(null)}>
                  {isBlockedLastAdmin ? 'Close' : 'Cancel'}
                </button>
                {!isBlockedLastAdmin && (
                  <button
                    type="button"
                    className={`btn ${toggleTarget?.isActive ? 'btn-danger' : 'btn-primary'}`}
                    onClick={() => void confirmToggleActive()}
                  >
                    {toggleTarget?.isActive ? 'Confirm Deactivate' : 'Confirm Activate'}
                  </button>
                )}
              </div>
            }
          >
            {actionError && <div className="field-error">{actionError}</div>}
            {isBlockedLastAdmin ? (
              <div className="modal-section-card" style={{ borderColor: 'var(--pos-due)', color: 'var(--pos-due)', fontSize: 13, fontWeight: 600 }}>
                Cannot deactivate the only active Hub Admin for this godown. Assign another active Hub Admin to {toggleTarget?.locationName} first.
              </div>
            ) : (
              <div style={{ fontSize: 13, color: 'var(--pos-muted)' }}>
                {toggleTarget?.isActive
                  ? 'Revokes all active sessions for this Hub Admin.'
                  : 'Restores login access for this Hub Admin.'}
              </div>
            )}
          </ModalCard>
        );
      })()}
    </div>
  );
}
