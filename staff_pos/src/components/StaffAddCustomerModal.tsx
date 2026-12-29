import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Copy, Lock, UserCheck, UserPlus } from 'lucide-react';
import { ModalCard } from './ModalCard';
import { staffPosApi } from '../services/api';
import type { UserRole } from '../../../shared/types';

interface DeliveryZone {
  id: string;
  zone_name: string;
  pincode: string;
  delivery_days?: string;
}

interface StaffAddCustomerModalProps {
  open: boolean;
  token: string;
  godownId: string;
  hubName: string;
  hubCode: string;
  userRole?: UserRole;
  onClose: () => void;
  onCreated: (customer: {
    customer_id: string;
    customer_code?: string;
    shop_name: string;
    phone: string;
    account_type?: string;
  }) => void;
  onSelectExisting: (customerId: string) => void;
}

const MOBILE_RE = /^[6-9]\d{9}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PINCODE_RE = /^\d{6}$/;

export function StaffAddCustomerModal({
  open,
  token,
  godownId,
  hubName,
  hubCode,
  userRole = 'STAFF',
  onClose,
  onCreated,
  onSelectExisting,
}: StaffAddCustomerModalProps) {
  const canEditCredit = userRole === 'LOCATION_ADMIN' || userRole === 'SUPER_ADMIN';

  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [accountType, setAccountType] = useState<'WALKIN_CASH' | 'REGULAR_B2B' | 'CREDIT_B2B' | 'HORECA'>('REGULAR_B2B');
  const [gstin, setGstin] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneCheck, setPhoneCheck] = useState<{
    exists: boolean;
    same_hub?: boolean;
    customer_id?: string;
    customer_code?: string;
    shop_name?: string;
    message?: string;
  } | null>(null);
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
  const [copiedPwd, setCopiedPwd] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    customer: {
      customer_id: string;
      customer_code?: string;
      shop_name: string;
      phone: string;
      account_type?: string;
    };
    geofence_warning: boolean;
    temporary_password?: string;
  } | null>(null);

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

  useEffect(() => {
    if (!open) return;
    resetForm();
    let cancelled = false;
    staffPosApi
      .getDeliveryZones(token, canEditCredit ? godownId : undefined)
      .then((res) => {
        if (!cancelled) setZones(res.zones || []);
      })
      .catch(() => {
        if (!cancelled) setZones([]);
      });
    return () => {
      cancelled = true;
    };
  }, [open, token, godownId, canEditCredit]);

  const isDirty = Boolean(
    shopName.trim() ||
      ownerName.trim() ||
      gstin.trim() ||
      email.trim() ||
      phone.trim() ||
      zoneRouteId ||
      address.trim() ||
      landmark.trim() ||
      pincode.trim() ||
      portalLoginEnabled ||
      (canEditCredit && (Number(creditLimit) > 0 || Number(openingDue) > 0 || openingDueNote.trim()))
  );

  const handlePhoneBlur = async () => {
    const clean = phone.replace(/\D/g, '').slice(-10);
    if (!MOBILE_RE.test(clean)) {
      setPhoneCheck(null);
      return;
    }
    try {
      const res = await staffPosApi.checkCustomerPhone(token, clean, canEditCredit ? godownId : undefined);
      setPhoneCheck(res);
    } catch {
      setPhoneCheck(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!shopName.trim()) {
      setError('Shop / Business Name is required');
      return;
    }
    if (!ownerName.trim()) {
      setError('Owner / Contact Name is required');
      return;
    }
    const cleanGstin = gstin.trim().toUpperCase();
    if (cleanGstin && !GSTIN_RE.test(cleanGstin)) {
      setError('Invalid 15-character Indian GSTIN format (e.g. 19AAAAA0000A1Z5)');
      return;
    }
    const cleanEmail = email.trim();
    if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
      setError('Enter a valid email address');
      return;
    }
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (!MOBILE_RE.test(cleanPhone)) {
      setError('Mobile Number must be a valid 10-digit Indian mobile starting with 6–9');
      return;
    }
    const cleanPincode = pincode.trim();
    if (cleanPincode && !PINCODE_RE.test(cleanPincode)) {
      setError('Pincode must be exactly 6 digits');
      return;
    }
    if (phoneCheck?.exists) return;

    const numericCredit = canEditCredit ? Math.max(0, Number(creditLimit) || 0) : 0;
    const numericDue = canEditCredit ? Math.max(0, Number(openingDue) || 0) : 0;
    if (numericDue > 0 && !openingDueNote.trim()) {
      setError('Opening balance note / bill reference is required when opening due > 0');
      return;
    }

    setSubmitting(true);
    try {
      const res = await staffPosApi.createStaffCustomer(token, {
        ...(canEditCredit ? { godown_id: godownId } : {}),
        shop_name: shopName.trim(),
        owner_name: ownerName.trim(),
        account_type: accountType,
        phone: cleanPhone,
        email: cleanEmail || undefined,
        gstin: cleanGstin || undefined,
        zone_route_id: zoneRouteId || undefined,
        address: address.trim() || undefined,
        landmark: landmark.trim() || undefined,
        pincode: cleanPincode || undefined,
        credit_limit: numericCredit,
        opening_due_amount: numericDue,
        opening_due_note: openingDueNote.trim() || undefined,
        portal_login_enabled: portalLoginEnabled,
      });

      if (res.temporary_password) {
        setCreatedResult(res);
      } else {
        onCreated(res.customer);
        onClose();
      }
    } catch (err: any) {
      if (err?.status === 409 || err?.code === 'PHONE_EXISTS') {
        setPhoneCheck({
          exists: true,
          same_hub: Boolean(err.sameHub),
          customer_id: err.existingCustomerId,
          message: err.message,
        });
      }
      setError(err?.message || 'Failed to create customer');
    } finally {
      setSubmitting(false);
    }
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: 11.5,
    fontWeight: 700,
    marginBottom: 4,
    color: 'var(--pos-charcoal)',
  };

  const sectionCardStyle: React.CSSProperties = {
    background: 'var(--pos-surface)',
    border: '1px solid var(--pos-border)',
    borderRadius: 12,
    padding: 14,
    display: 'grid',
    gap: 10,
  };

  return (
    <ModalCard
      open={open}
      onClose={onClose}
      size="md"
      isDirty={isDirty && !createdResult}
      icon={<UserPlus size={18} />}
      title={`Add Customer (${hubCode})`}
      subtitle={`Onboard B2B shopkeeper directly to ${hubName}`}
      footerLeft={
        createdResult ? (
          <span className="muted" style={{ fontSize: 11.5 }}>
            Customer added to {hubName}
          </span>
        ) : (
          <span className="muted" style={{ fontSize: 11.5 }}>
            Active cart &amp; billing entries stay preserved
          </span>
        )
      }
      footerRight={
        createdResult ? (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onCreated(createdResult.customer);
              onClose();
            }}
          >
            Done &amp; Select Customer
          </button>
        ) : (
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button
              type="submit"
              form="staff-add-customer-form"
              className="btn btn-primary"
              disabled={submitting || Boolean(phoneCheck?.exists)}
            >
              {submitting ? 'Creating...' : 'Create Customer'}
            </button>
          </div>
        )
      }
    >
      {createdResult ? (
        <div style={{ display: 'grid', gap: 14 }}>
          <div
            style={{
              padding: 16,
              background: 'rgba(93, 114, 96, 0.1)',
              border: '1px solid rgba(93, 114, 96, 0.3)',
              borderRadius: 12,
            }}
          >
            <strong style={{ fontSize: 15, color: 'var(--pos-sage)' }}>Customer Account Created</strong>
            <div style={{ fontSize: 13, marginTop: 6 }}>
              <strong>{createdResult.customer.shop_name}</strong> ({createdResult.customer.customer_code || 'Assigned'}) is now active in{' '}
              {hubName}.
            </div>
            {createdResult.geofence_warning && (
              <div style={{ fontSize: 12, color: 'var(--pos-ochre)', marginTop: 6 }}>
                Note: Entered pincode is outside {hubCode} serviceable geofence.
              </div>
            )}
          </div>

          {createdResult.temporary_password && (
            <div style={sectionCardStyle}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--pos-navy)' }}>
                One-Time Storefront Temporary Password
              </div>
              <div style={{ display: 'grid', gap: 4, fontSize: 12.5 }}>
                <div>
                  Customer Code: <strong className="mono">{createdResult.customer.customer_code || '—'}</strong>
                </div>
                <div>
                  Mobile Number: <strong className="mono">{createdResult.customer.phone}</strong>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <code
                  className="mono"
                  style={{
                    fontSize: 17,
                    fontWeight: 700,
                    background: 'var(--bg-inset)',
                    padding: '8px 14px',
                    borderRadius: 8,
                    border: '1px solid var(--pos-border)',
                    letterSpacing: '0.04em',
                  }}
                >
                  {createdResult.temporary_password}
                </code>
                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                  onClick={() => {
                    navigator.clipboard?.writeText(createdResult.temporary_password || '');
                    setCopiedPwd(true);
                  }}
                >
                  {copiedPwd ? <Check size={14} /> : <Copy size={14} />}
                  {copiedPwd ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="muted" style={{ fontSize: 11.5 }}>
                Share this password with the shopkeeper. They will be required to change it on first login.
              </div>
            </div>
          )}
        </div>
      ) : (
        <form id="staff-add-customer-form" onSubmit={handleSubmit} noValidate style={{ display: 'grid', gap: 14 }}>
          {error && (
            <div
              style={{
                padding: '10px 12px',
                background: 'rgba(180, 67, 50, 0.1)',
                border: '1px solid rgba(180, 67, 50, 0.28)',
                borderRadius: 10,
                color: 'var(--pos-due)',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              {error}
            </div>
          )}

          {/* 1. Business & Identity */}
          <div style={sectionCardStyle}>
            <strong style={{ fontSize: 13, color: 'var(--pos-navy)' }}>1. Business &amp; Identity</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={labelStyle}>Shop / Business Name *</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="e.g. Maa Kali Bhandar"
                />
              </div>
              <div>
                <label style={labelStyle}>Owner / Contact Name *</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  placeholder="e.g. Subhash Mondal"
                />
              </div>
              <div>
                <label style={labelStyle}>Account Type *</label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={accountType}
                  onChange={(e) => setAccountType(e.target.value as any)}
                >
                  <option value="REGULAR_B2B">Regular B2B</option>
                  <option value="CREDIT_B2B">Credit B2B (Monthly)</option>
                  <option value="WALKIN_CASH">Walk-In Cash</option>
                  <option value="HORECA">HoReCa / Bulk</option>
                </select>
              </div>
              <div>
                <label style={labelStyle}>GSTIN (Optional)</label>
                <input
                  className="input mono"
                  style={{ width: '100%', textTransform: 'uppercase' }}
                  maxLength={15}
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  placeholder="19AAAAA0000A1Z5"
                />
              </div>
            </div>
            <div>
              <label style={labelStyle}>Email (Optional)</label>
              <input
                className="input"
                type="email"
                style={{ width: '100%' }}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="shop@example.com"
              />
            </div>
          </div>

          {/* 2. Contact & Portal Login */}
          <div style={sectionCardStyle}>
            <strong style={{ fontSize: 13, color: 'var(--pos-navy)' }}>2. Contact &amp; Portal Login</strong>
            <div>
              <label style={labelStyle}>Mobile Number (10-digit Indian) *</label>
              <input
                className="input mono"
                style={{ width: '100%' }}
                maxLength={10}
                inputMode="numeric"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setPhoneCheck(null);
                }}
                onBlur={handlePhoneBlur}
                placeholder="10-digit mobile starting 6–9"
              />
              {phoneCheck?.exists && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: phoneCheck.same_hub ? 'rgba(200, 146, 65, 0.12)' : 'rgba(180, 67, 50, 0.1)',
                    border: `1px solid ${phoneCheck.same_hub ? 'rgba(200, 146, 65, 0.35)' : 'rgba(180, 67, 50, 0.28)'}`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
                    <AlertTriangle size={15} color={phoneCheck.same_hub ? 'var(--pos-ochre)' : 'var(--pos-due)'} />
                    <span>
                      {phoneCheck.same_hub
                        ? `Already registered in ${hubCode}${phoneCheck.shop_name ? `: ${phoneCheck.shop_name}` : ''}${
                            phoneCheck.customer_code ? ` (${phoneCheck.customer_code})` : ''
                          }.`
                        : 'A customer with this mobile number already exists in another hub.'}
                    </span>
                  </div>
                  {phoneCheck.same_hub && phoneCheck.customer_id && (
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '5px 10px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      onClick={() => {
                        onSelectExisting(phoneCheck.customer_id!);
                        onClose();
                      }}
                    >
                      <UserCheck size={13} />
                      Select Existing Account
                    </button>
                  )}
                </div>
              )}
            </div>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={portalLoginEnabled}
                onChange={(e) => setPortalLoginEnabled(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                <strong>Enable Storefront Login</strong>
                <span className="muted" style={{ display: 'block', fontSize: 11.5, marginTop: 2 }}>
                  Allows the shopkeeper to log into the customer mobile app using an auto-generated temporary password.
                </span>
              </span>
            </label>
          </div>

          {/* 3. Delivery & Hub Assignment */}
          <div style={sectionCardStyle}>
            <strong style={{ fontSize: 13, color: 'var(--pos-navy)' }}>3. Delivery &amp; Hub Assignment</strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div>
                <label style={labelStyle}>Assigned Godown / Hub</label>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--pos-border)',
                    background: 'var(--bg-inset)',
                    fontSize: 12.5,
                    fontWeight: 600,
                    color: 'var(--pos-charcoal)',
                  }}
                >
                  <Lock size={13} color="var(--pos-muted)" />
                  <span>
                    {hubName} · {hubCode}
                  </span>
                </div>
              </div>
              <div>
                <label style={labelStyle}>Delivery Zone / Route</label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={zoneRouteId}
                  onChange={(e) => setZoneRouteId(e.target.value)}
                >
                  <option value="">Select route / zone</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.zone_name} ({z.pincode})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle}>Pincode (6 digits)</label>
                <input
                  className="input mono"
                  style={{ width: '100%' }}
                  maxLength={6}
                  inputMode="numeric"
                  value={pincode}
                  onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="700001"
                />
              </div>
              <div>
                <label style={labelStyle}>Landmark</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={landmark}
                  onChange={(e) => setLandmark(e.target.value)}
                  placeholder="Near market / chowk"
                />
              </div>
            </div>
            <div>
              <label style={labelStyle}>Full Delivery Address</label>
              <input
                className="input"
                style={{ width: '100%' }}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Shop no., street, area"
              />
            </div>
          </div>

          {/* 4. Credit & Opening Balance */}
          <div style={sectionCardStyle}>
            <strong style={{ fontSize: 13, color: 'var(--pos-navy)' }}>4. Credit &amp; Opening Balance</strong>
            {canEditCredit ? (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={labelStyle}>Credit Limit (₹)</label>
                    <input
                      className="input tabular"
                      type="number"
                      min={0}
                      style={{ width: '100%' }}
                      value={creditLimit}
                      onChange={(e) => setCreditLimit(e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={labelStyle}>Opening Pending Due (₹)</label>
                    <input
                      className="input tabular"
                      type="number"
                      min={0}
                      style={{ width: '100%' }}
                      value={openingDue}
                      onChange={(e) => setOpeningDue(e.target.value)}
                    />
                  </div>
                </div>
                {Number(openingDue) > 0 && (
                  <div>
                    <label style={labelStyle}>Opening Balance Note / Old Bill Ref *</label>
                    <input
                      className="input"
                      style={{ width: '100%' }}
                      value={openingDueNote}
                      onChange={(e) => setOpeningDueNote(e.target.value)}
                      placeholder="e.g., Old register balance B/F"
                    />
                  </div>
                )}
              </>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--pos-border)',
                      background: 'var(--bg-inset)',
                    }}
                  >
                    <div className="muted" style={{ fontSize: 11 }}>
                      Credit Limit
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>Cash Only (₹0.00)</div>
                  </div>
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--pos-border)',
                      background: 'var(--bg-inset)',
                    }}
                  >
                    <div className="muted" style={{ fontSize: 11 }}>
                      Opening Pending Due
                    </div>
                    <div className="tabular" style={{ fontSize: 13, fontWeight: 700, marginTop: 2 }}>
                      ₹0.00
                    </div>
                  </div>
                </div>
                <div className="muted" style={{ fontSize: 11.5 }}>
                  Credit limits and opening balances are configured by your Hub Admin or Super Admin.
                </div>
              </div>
            )}
          </div>
        </form>
      )}
    </ModalCard>
  );
}
