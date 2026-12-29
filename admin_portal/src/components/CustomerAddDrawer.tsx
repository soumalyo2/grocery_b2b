import { useState } from 'react';
import { AlertTriangle, Check, Copy, Plus, UserPlus } from 'lucide-react';
import { adminApi } from '../services/api';
import { ModalCard } from './ModalCard';

export function CustomerAddDrawer({
  token,
  location,
  zones,
  onClose,
  onCreated,
  onOpenExistingProfile,
  onCreateFirstOrder,
}: {
  token: string;
  location: { id: string; name: string; code: string } | null;
  zones: any[];
  onClose: () => void;
  onCreated: () => void;
  onOpenExistingProfile: (customerId: string) => void;
  onCreateFirstOrder: (customerId: string) => void;
}) {
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [accountType, setAccountType] = useState<'WALKIN_CASH' | 'REGULAR_B2B' | 'CREDIT_B2B' | 'HORECA'>('REGULAR_B2B');
  const [gstin, setGstin] = useState('');
  const [email, setEmail] = useState('');

  const [phone, setPhone] = useState('');
  const [phoneCheck, setPhoneCheck] = useState<any | null>(null);
  const [portalLoginEnabled, setPortalLoginEnabled] = useState(false);

  const [zoneRouteId, setZoneRouteId] = useState('');
  const [address, setAddress] = useState('');
  const [landmark, setLandmark] = useState('');
  const [pincode, setPincode] = useState('');

  const [creditLimit, setCreditLimit] = useState('0');
  const [openingDue, setOpeningDue] = useState('0');
  const [openingDueNote, setOpeningDueNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createdResult, setCreatedResult] = useState<{
    customer: any;
    geofence_warning?: boolean;
    temporary_password?: string;
  } | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  const handlePhoneBlur = async () => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      setPhoneCheck(null);
      return;
    }
    try {
      const res = await adminApi.checkCustomerPhone(token, phone);
      setPhoneCheck(res);
    } catch {
      setPhoneCheck(null);
    }
  };

  const resetForm = () => {
    setShopName('');
    setOwnerName('');
    setAccountType('REGULAR_B2B');
    setGstin('');
    setEmail('');
    setPhone('');
    setPhoneCheck(null);
    setPortalLoginEnabled(false);
    setZoneRouteId('');
    setAddress('');
    setLandmark('');
    setPincode('');
    setCreditLimit('0');
    setOpeningDue('0');
    setOpeningDueNote('');
    setError(null);
    setCreatedResult(null);
    setCopiedPwd(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phoneCheck?.exists) return;
    const cleanGstin = gstin.trim().toUpperCase();
    if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
      setError('Invalid 15-character Indian GSTIN format (e.g. 19AAAAA0000A1Z5)');
      return;
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid email address');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.createHubCustomer(token, {
        shop_name: shopName.trim(),
        owner_name: ownerName.trim(),
        account_type: accountType,
        phone: phone.trim(),
        email: cleanEmail || undefined,
        gstin: cleanGstin || undefined,
        zone_route_id: zoneRouteId || undefined,
        address: address.trim() || undefined,
        landmark: landmark.trim() || undefined,
        pincode: pincode.trim() || undefined,
        credit_limit: Number(creditLimit || 0),
        opening_due_amount: Number(openingDue || 0),
        opening_due_note: openingDueNote.trim() || undefined,
        portal_login_enabled: portalLoginEnabled,
      });
      setCreatedResult(res);
      onCreated();
    } catch (err: any) {
      setError(err?.message || 'Failed to create customer');
    } finally {
      setSubmitting(false);
    }
  };

  const openingDueNum = Number(openingDue || 0);
  const isDirty = Boolean(shopName || ownerName || phone || gstin || address || openingDueNum > 0);

  return (
    <ModalCard
      open={true}
      onClose={onClose}
      size="md"
      title={`Add Customer (${location?.code || 'HUB'})`}
      subtitle={`Onboard B2B shopkeeper directly to ${location?.name || 'this hub'}`}
      icon={<UserPlus size={18} />}
      isDirty={!createdResult && isDirty}
      footerRight={
        !createdResult ? (
          <>
            <button type="button" className="btn btn-outline" onClick={onClose}>Cancel</button>
            <button type="submit" form="add-customer-form" className="btn btn-primary" disabled={submitting || Boolean(phoneCheck?.exists)}>
              {submitting ? 'Creating...' : 'Create Customer'}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-outline" onClick={onClose}>Close</button>
        )
      }
    >
      {createdResult ? (
        <div className="card" style={{ padding: 18, display: 'grid', gap: 12 }}>
          <div style={{ fontWeight: 800, fontSize: 16, color: '#2D6A3E' }}>
            Customer Onboarded: {createdResult.customer.shop_name}
          </div>
          <div style={{ fontSize: 13 }}>
            Customer Code: <code>{createdResult.customer.customer_code}</code> · Phone: {createdResult.customer.phone}
          </div>
          {createdResult.geofence_warning && (
            <div className="pill badge-preparing" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 8 }}>
              <AlertTriangle size={15} />
              <span>Note: Pincode is outside {location?.code} standard serviceable zones.</span>
            </div>
          )}
          {createdResult.temporary_password && (
            <div style={{ padding: 14, borderRadius: 10, background: '#FEF7E7', border: '1px solid #F3D8A0', display: 'grid', gap: 8 }}>
              <strong style={{ fontSize: 13, color: '#9A5D08' }}>One-Time Temporary Password</strong>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <code style={{ fontSize: 16, fontWeight: 800, padding: '6px 10px', background: '#FFFFFF', borderRadius: 6, border: '1px solid #DFD6C8' }}>
                  {createdResult.temporary_password}
                </code>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    navigator.clipboard.writeText(createdResult.temporary_password!);
                    setCopiedPwd(true);
                  }}
                >
                  {copiedPwd ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
              <div style={{ fontSize: 12, color: '#9A5D08' }}>
                This password will not be shown again. Ask the customer to change it on first login.
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onClose();
                onCreateFirstOrder(createdResult.customer.customer_id);
              }}
            >
              Create First Order
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                onClose();
                onOpenExistingProfile(createdResult.customer.customer_id);
              }}
            >
              View Profile
            </button>
            <button type="button" className="btn btn-outline" onClick={resetForm}>
              <Plus size={14} /> Add Another
            </button>
          </div>
        </div>
      ) : (
        <form id="add-customer-form" onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
              {error && (
                <div className="pill badge-due" style={{ display: 'block', padding: '10px 12px', borderRadius: 10 }}>
                  {error}
                </div>
              )}

              {/* Section 1: Business & Identity */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <strong style={{ fontSize: 13 }}>1. Business &amp; Identity</strong>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Shop / Business Name *</label>
                    <input className="input" style={{ width: '100%' }} value={shopName} onChange={(e) => setShopName(e.target.value)} required />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Owner / Contact Name *</label>
                    <input className="input" style={{ width: '100%' }} value={ownerName} onChange={(e) => setOwnerName(e.target.value)} required />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Account Type *</label>
                    <select className="select" style={{ width: '100%' }} value={accountType} onChange={(e) => setAccountType(e.target.value as any)}>
                      <option value="REGULAR_B2B">Regular B2B</option>
                      <option value="CREDIT_B2B">Credit B2B (Monthly)</option>
                      <option value="WALKIN_CASH">Walk-In Cash</option>
                      <option value="HORECA">HoReCa / Bulk</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>GSTIN (Optional)</label>
                    <input className="input" style={{ width: '100%', textTransform: 'uppercase' }} maxLength={15} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="19AAAAA0000A1Z5" />
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Email (Optional)</label>
                  <input className="input" type="email" style={{ width: '100%' }} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="shop@example.com" />
                </div>
              </div>

              {/* Section 2: Contact & Portal Login */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <strong style={{ fontSize: 13 }}>2. Contact &amp; Portal Login</strong>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Mobile Number (10-digit Indian) *</label>
                  <input
                    className="input"
                    style={{ width: '100%' }}
                    maxLength={14}
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      setPhoneCheck(null);
                    }}
                    onBlur={handlePhoneBlur}
                    placeholder="e.g. 9874729901"
                    required
                  />
                  {phoneCheck?.exists && phoneCheck.same_hub && (
                    <div className="pill badge-due" style={{ marginTop: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 8 }}>
                      <span>Already registered here as <strong>{phoneCheck.shop_name}</strong> ({phoneCheck.customer_code})</span>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ fontSize: 11.5, padding: '3px 8px' }}
                        onClick={() => {
                          onClose();
                          onOpenExistingProfile(phoneCheck.customer_id);
                        }}
                      >
                        Open Existing Profile
                      </button>
                    </div>
                  )}
                  {phoneCheck?.exists && !phoneCheck.same_hub && (
                    <div className="pill badge-due" style={{ marginTop: 6, display: 'block', padding: '8px 12px', borderRadius: 8 }}>
                      {phoneCheck.message}
                    </div>
                  )}
                </div>

                <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
                  <input type="checkbox" checked={portalLoginEnabled} onChange={(e) => setPortalLoginEnabled(e.target.checked)} />
                  <span>
                    <strong>Enable Storefront Login</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                      Generates a one-time temporary password shown once after creation.
                    </div>
                  </span>
                </label>
              </div>

              {/* Section 3: Delivery & Hub Assignment */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <strong style={{ fontSize: 13 }}>3. Delivery &amp; Hub Assignment</strong>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Assigned Godown / Hub</label>
                    <input className="input" style={{ width: '100%', opacity: 0.75 }} value={`${location?.name || 'Hub'} · ${location?.code || ''}`} readOnly />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Delivery Zone / Route</label>
                    <select className="select" style={{ width: '100%' }} value={zoneRouteId} onChange={(e) => setZoneRouteId(e.target.value)}>
                      <option value="">Select zone / route...</option>
                      {zones.map((z) => (
                        <option key={z.id} value={z.id}>{z.area_name} ({z.pincode})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Pincode (6 digits)</label>
                    <input className="input" maxLength={6} style={{ width: '100%' }} value={pincode} onChange={(e) => setPincode(e.target.value.replace(/\D/g, ''))} placeholder="700124" />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Landmark</label>
                    <input className="input" style={{ width: '100%' }} value={landmark} onChange={(e) => setLandmark(e.target.value)} />
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Full Delivery Address</label>
                  <input className="input" style={{ width: '100%' }} value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Shop no., street, market" />
                </div>
              </div>

              {/* Section 4: Credit & Opening Balance */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <strong style={{ fontSize: 13 }}>4. Credit &amp; Opening Balance</strong>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Credit Limit (₹)</label>
                    <input className="input" type="number" min="0" step="1" style={{ width: '100%' }} value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Opening Pending Due (₹)</label>
                    <input className="input" type="number" min="0" step="0.01" style={{ width: '100%' }} value={openingDue} onChange={(e) => setOpeningDue(e.target.value)} />
                  </div>
                </div>
                {openingDueNum > 0 && (
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#B44332', marginBottom: 4 }}>
                      Opening Balance Note / Bill Ref *
                    </label>
                    <input
                      className="input"
                      style={{ width: '100%' }}
                      value={openingDueNote}
                      onChange={(e) => setOpeningDueNote(e.target.value)}
                      placeholder="e.g. Old register balance Bill #204"
                      required
                    />
                  </div>
                )}
              </div>
            </form>
      )}
    </ModalCard>
  );
}
