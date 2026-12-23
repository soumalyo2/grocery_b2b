import { useCallback, useEffect, useState } from 'react';
import { crmApi, formatRupees } from '../services/api';

export function LocationsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [locations, setLocations] = useState<any[]>([]);
  const [branches, setBranches] = useState<any[]>([]);
  const [bCode, setBCode] = useState('');
  const [bName, setBName] = useState('');
  const [bAddress, setBAddress] = useState('');
  const [bCity, setBCity] = useState('Kolkata');
  const [bPincode, setBPincode] = useState('700001');
  const [pincode, setPincode] = useState('');
  const [areaName, setAreaName] = useState('');
  const [pinLoc, setPinLoc] = useState('loc_kolkata');
  const [extraRupees, setExtraRupees] = useState('0');
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    crmApi.getLocations(token).then((r) => setLocations(r.locations));
    crmApi.getBranches(token).then((r) => setBranches(r.branches || [])).catch(() => {});
  }, [token]);

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await crmApi.createBranch(token, {
        code: bCode,
        name: bName,
        address: bAddress,
        city: bCity,
        pincode: bPincode,
      });
      setBCode('');
      setBName('');
      setBAddress('');
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const handleAssignGodownBranch = async (locationId: string, branchId: string) => {
    await crmApi.assignLocationBranch(token, locationId, branchId || null);
    load();
  };

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const toggle = async (loc: any) => {
    await crmApi.setLocationStatus(token, loc.id, !loc.isActive);
    load();
  };

  const handleAddPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      await crmApi.addPincode(token, {
        pincode,
        areaName,
        locationId: pinLoc,
        extraChargePaise: Math.round(Number(extraRupees || 0) * 100),
      });
      setPincode('');
      setAreaName('');
      setExtraRupees('0');
      load();
    } catch (e: any) {
      setErr(e.message);
    }
  };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Branches, Godowns & Serviceable Pincodes</h1>

      <div className="card" style={{ marginBottom: 18 }}>
        <h3 style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Branch → Multi-Godown Hierarchy</h3>
        <form onSubmit={handleCreateBranch} className="toolbar" style={{ marginBottom: 14, flexWrap: 'wrap' }}>
          <input className="input" placeholder="Code (e.g. BR-KOL-02)" value={bCode} onChange={(e) => setBCode(e.target.value)} required style={{ width: 140 }} />
          <input className="input" placeholder="Branch Name" value={bName} onChange={(e) => setBName(e.target.value)} required />
          <input className="input" placeholder="Address" value={bAddress} onChange={(e) => setBAddress(e.target.value)} required />
          <input className="input" placeholder="City" value={bCity} onChange={(e) => setBCity(e.target.value)} required style={{ width: 120 }} />
          <input className="input" placeholder="Pincode" value={bPincode} onChange={(e) => setBPincode(e.target.value)} required style={{ width: 110 }} />
          <button type="submit" className="btn btn-primary">+ Create Branch</button>
        </form>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
          {branches.map((br) => (
            <div key={br.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
              <div style={{ fontWeight: 800 }}>{br.name} ({br.code})</div>
              <div style={{ fontSize: 11, color: '#64748b', marginBottom: 6 }}>{br.address}, {br.city} - {br.pincode}</div>
              <div style={{ fontSize: 12 }}>
                <strong>Godowns ({br.godowns?.length || 0}):</strong>{' '}
                {(br.godowns || []).map((g: any) => g.name).join(', ') || 'None assigned'}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, marginBottom: 20 }}>
        {locations.map((loc) => (
          <div key={loc.id} className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <h3 style={{ fontSize: 17, fontWeight: 800 }}>{loc.name}</h3>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{loc.address}</div>
              </div>
              <span className={`pill ${loc.isActive ? 'pill-accepted' : 'pill-rejected'}`}>
                {loc.isActive ? 'Active' : 'Inactive'}
              </span>
            </div>

            <div style={{ marginTop: 12, fontSize: 13, display: 'grid', gap: 4 }}>
              <div><strong>Total Bookings:</strong> {loc.metrics.totalBookings}</div>
              <div><strong>Inventory Value:</strong> {formatRupees(loc.metrics.inventoryValuePaise)}</div>
              <div><strong>Serviceable Pincodes:</strong> {loc.pincodes.map((p: any) => p.pincode).join(', ')}</div>
              <div>
                <strong>Assigned Admin:</strong>{' '}
                {loc.assignedAdmins.map((a: any) => `${a.name} (${a.phone})`).join(', ') || 'None'}
              </div>
            </div>

            <div style={{ marginTop: 14, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <select
                className="select"
                style={{ width: 'auto' }}
                value={loc.branch_id || loc.branchId || ''}
                onChange={(e) => void handleAssignGodownBranch(loc.id, e.target.value)}
              >
                <option value="">Unassigned Branch</option>
                {branches.map((br) => (
                  <option key={br.id} value={br.id}>Branch: {br.name}</option>
                ))}
              </select>
              <button className={`btn ${loc.isActive ? 'btn-danger' : 'btn-primary'}`} onClick={() => toggle(loc)}>
                {loc.isActive ? 'Deactivate Godown' : 'Activate Godown'}
              </button>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h3 style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Add Serviceable Pincode</h3>
        {err && <div style={{ color: '#dc2626', fontSize: 13, marginBottom: 8 }}>{err}</div>}
        <form onSubmit={handleAddPin} className="toolbar" style={{ marginBottom: 0 }}>
          <input className="input" placeholder="6-digit Pincode" value={pincode} onChange={(e) => setPincode(e.target.value)} required />
          <input className="input" placeholder="Delivery Area Name" value={areaName} onChange={(e) => setAreaName(e.target.value)} required />
          <select className="select" value={pinLoc} onChange={(e) => setPinLoc(e.target.value)}>
            <option value="loc_kolkata">Kolkata Central</option>
            <option value="loc_howrah">Howrah Hub</option>
            <option value="loc_n24p">North 24 Parganas</option>
          </select>
          <input className="input" type="number" placeholder="Area Extra ₹" value={extraRupees} onChange={(e) => setExtraRupees(e.target.value)} style={{ width: 120 }} />
          <button type="submit" className="btn btn-primary">Add Pincode</button>
        </form>
      </div>
    </div>
  );
}

export function AdminsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [admins, setAdmins] = useState<any[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [locationId, setLocationId] = useState('loc_kolkata');
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    crmApi.getAdmins(token).then((r) => setAdmins(r.admins));
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await crmApi.createAdmin(token, { name, phone, password, locationId });
      setName('');
      setPhone('');
      setPassword('');
      load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const toggleActive = async (adm: any) => {
    await crmApi.updateAdmin(token, adm.id, { isActive: !adm.isActive });
    load();
  };

  const handleResetPass = async (adm: any) => {
    const newPass = window.prompt(`Enter new demo password for ${adm.name} (min 6 chars):`);
    if (!newPass || newPass.length < 6) return;
    await crmApi.resetAdminPassword(token, adm.id, newPass);
    window.alert('Password reset successfully.');
  };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Admin Management</h1>

      <div className="card" style={{ marginBottom: 18 }}>
        <h3 style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Create Location Admin</h3>
        {error && <div style={{ color: '#991b1b', fontSize: 13, marginBottom: 10 }}>{error}</div>}
        <form onSubmit={handleCreate} className="toolbar" style={{ marginBottom: 0 }}>
          <input className="input" placeholder="Admin Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <input className="input" placeholder="10-digit Phone" value={phone} onChange={(e) => setPhone(e.target.value)} required />
          <input className="input" type="password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <select className="select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="loc_kolkata">Kolkata Central</option>
            <option value="loc_howrah">Howrah Hub</option>
            <option value="loc_n24p">North 24 Parganas</option>
          </select>
          <button type="submit" className="btn btn-primary">Create Admin</button>
        </form>
      </div>

      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Phone</th>
              <th>Assigned Godown</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {admins.map((a) => (
              <tr key={a.id}>
                <td style={{ fontWeight: 700 }}>{a.name}</td>
                <td>{a.phone}</td>
                <td>{a.locationName || a.locationId}</td>
                <td><span className={`pill ${a.isActive ? 'pill-accepted' : 'pill-rejected'}`}>{a.isActive ? 'Active' : 'Deactivated'}</span></td>
                <td style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-outline" onClick={() => toggleActive(a)}>{a.isActive ? 'Deactivate' : 'Activate'}</button>
                  <button className="btn btn-outline" onClick={() => handleResetPass(a)}>Reset Password</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
