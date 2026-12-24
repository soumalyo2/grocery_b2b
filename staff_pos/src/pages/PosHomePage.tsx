import { useState } from 'react';
import { Banknote, FileText, Printer, ShoppingCart, Truck } from 'lucide-react';
import { fmtDateTwoLine, fmtInrPaise, ORDER_TYPE_LABELS } from '../utils/formatters';
import { ModalCard } from '../components/ModalCard';
import { printThermalBill } from '../utils/printBill';
import { staffPosApi } from '../services/api';
import type { UserDto } from '../../../shared/types';

export type PosLauncherAction = 'walk_in' | 'truck_receiving' | 'dues' | 'invoices';

export function PosHomePage({
  token,
  user,
  godownName,
  godownCode,
  todayBillsCount,
  todayCollectionPaise,
  pendingDueAccountsCount,
  assignedTrucksCount,
  recentBills,
  onNavigate,
}: {
  token: string;
  user: UserDto;
  godownName: string;
  godownCode: string;
  todayBillsCount: number;
  todayCollectionPaise: number;
  pendingDueAccountsCount: number;
  assignedTrucksCount: number;
  recentBills: any[];
  onNavigate: (action: PosLauncherAction) => void;
}) {
  const [previewInvoice, setPreviewInvoice] = useState<any | null>(null);

  const canBill = user.canBillPos !== false && user.role !== 'GODOWN_STAFF';
  const canCollect = user.canCollectDue !== false && user.role !== 'GODOWN_STAFF';
  const canReceive = Boolean(user.canReceiveTrucks) || user.role === 'GODOWN_STAFF' || user.role === 'SUPER_ADMIN' || user.role === 'LOCATION_ADMIN';

  const openReprint = async (billId: string) => {
    try {
      const res = await staffPosApi.getInvoice(token, billId);
      setPreviewInvoice(res.invoice);
    } catch {
      // ignore
    }
  };

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      {/* Hero Banner */}
      <div
        className="card"
        style={{
          background: 'linear-gradient(135deg, #1A2E40 0%, #26425A 100%)',
          color: '#FFFFFF',
          padding: '22px 24px',
          display: 'grid',
          gap: 16,
          border: 'none',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, color: '#DECBB7', fontWeight: 700, letterSpacing: '0.04em' }}>
              {godownName.toUpperCase()} · {godownCode}
            </div>
            <h1 style={{ margin: '4px 0 0', fontSize: 22, fontWeight: 800 }}>
              Welcome back, {user.name}
            </h1>
          </div>
          <span
            className="pill"
            style={{ background: 'rgba(255,255,255,0.14)', color: '#FFFFFF', fontWeight: 700 }}
          >
            {user.staffCode || (user.role === 'GODOWN_STAFF' ? 'Godown Staff' : 'Counter Staff')}
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
          <div style={{ background: 'rgba(255,255,255,0.1)', borderRadius: 10, padding: '10px 14px' }}>
            <div style={{ fontSize: 11, color: '#CBD5E1', fontWeight: 600 }}>TODAY'S BILLS</div>
            <div className="tabular" style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{todayBillsCount}</div>
          </div>
          <div style={{ background: 'rgba(255,255,255,0.1)', borderRadius: 10, padding: '10px 14px' }}>
            <div style={{ fontSize: 11, color: '#CBD5E1', fontWeight: 600 }}>TODAY'S COLLECTION</div>
            <div className="tabular" style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{fmtInrPaise(todayCollectionPaise)}</div>
          </div>
          <div style={{ background: 'rgba(255,255,255,0.1)', borderRadius: 10, padding: '10px 14px' }}>
            <div style={{ fontSize: 11, color: '#CBD5E1', fontWeight: 600 }}>PENDING DUES</div>
            <div className="tabular" style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{pendingDueAccountsCount} accts</div>
          </div>
          <div style={{ background: 'rgba(255,255,255,0.1)', borderRadius: 10, padding: '10px 14px' }}>
            <div style={{ fontSize: 11, color: '#CBD5E1', fontWeight: 600 }}>ASSIGNED TRUCKS</div>
            <div className="tabular" style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>{assignedTrucksCount} tasks</div>
          </div>
        </div>
      </div>

      {/* 2x2 Launcher Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
        {canBill && (
          <button
            type="button"
            className="card"
            onClick={() => onNavigate('walk_in')}
            style={{
              padding: 20,
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              gap: 14,
              alignItems: 'flex-start',
              borderLeft: '5px solid #1A2E40',
            }}
          >
            <div style={{ width: 44, height: 44, borderRadius: 12, background: '#1A2E40', color: '#FFFFFF', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <ShoppingCart size={20} />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>New Walk-In Bill</div>
              <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 4 }}>
                Fast counter checkout with visual SKU picker, split Cash/UPI, lock &amp; print.
              </div>
            </div>
          </button>
        )}

        {canReceive && (
          <button
            type="button"
            className="card"
            onClick={() => onNavigate('truck_receiving')}
            style={{
              padding: 20,
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              gap: 14,
              alignItems: 'flex-start',
              borderLeft: '5px solid #C89241',
            }}
          >
            <div style={{ width: 44, height: 44, borderRadius: 12, background: '#C89241', color: '#FFFFFF', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <Truck size={20} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 16, fontWeight: 800 }}>Truck Receiving</span>
                {assignedTrucksCount > 0 && (
                  <span className="pill" style={{ background: '#FBF2E4', color: '#9A5D08', fontWeight: 800 }}>
                    {assignedTrucksCount} Pending
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 4 }}>
                Open assigned unloading tasks, blind counts, and photo evidence uploads.
              </div>
            </div>
          </button>
        )}

        {canCollect && (
          <button
            type="button"
            className="card"
            onClick={() => onNavigate('dues')}
            style={{
              padding: 20,
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              gap: 14,
              alignItems: 'flex-start',
              borderLeft: '5px solid #B44332',
            }}
          >
            <div style={{ width: 44, height: 44, borderRadius: 12, background: '#B44332', color: '#FFFFFF', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <Banknote size={20} />
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <span style={{ fontSize: 16, fontWeight: 800 }}>Collect Due</span>
                {pendingDueAccountsCount > 0 && (
                  <span className="pill" style={{ background: '#F9E8E5', color: '#B44332', fontWeight: 800 }}>
                    {pendingDueAccountsCount} Accounts
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 4 }}>
                Partial, full, or split Cash/UPI installments &amp; printable receipt.
              </div>
            </div>
          </button>
        )}

        {canBill && (
          <button
            type="button"
            className="card"
            onClick={() => onNavigate('invoices')}
            style={{
              padding: 20,
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              gap: 14,
              alignItems: 'flex-start',
              borderLeft: '5px solid #4B6B88',
            }}
          >
            <div style={{ width: 44, height: 44, borderRadius: 12, background: '#4B6B88', color: '#FFFFFF', display: 'grid', placeItems: 'center', flexShrink: 0 }}>
              <FileText size={20} />
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800 }}>Recent Bills &amp; Returns</div>
              <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 4 }}>
                Lookup locked invoices to reprint receipts or submit return requests for Hub Admin approval.
              </div>
            </div>
          </button>
        )}
      </div>

      {/* Recent Locked Bills Strip */}
      {canBill && (
        <div className="table-card">
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--pos-border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 14 }}>Recent Locked Bills ({godownCode})</strong>
            <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => onNavigate('invoices')}>
              View All
            </button>
          </div>
          <div className="table-scroll" style={{ maxHeight: 300 }}>
            <table className="inv-table">
              <thead>
                <tr>
                  <th>INVOICE NO.</th>
                  <th>DATE &amp; TIME</th>
                  <th>TYPE</th>
                  <th>CUSTOMER</th>
                  <th style={{ textAlign: 'right' }}>TOTAL</th>
                  <th style={{ textAlign: 'right' }}>DUE</th>
                  <th style={{ textAlign: 'right' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {recentBills.slice(0, 6).map((b) => {
                  const dt = fmtDateTwoLine(b.created_at || b.createdAt);
                  const due = b.due_amount_paise ?? b.dueAmountPaise ?? 0;
                  const total = b.total_amount_paise ?? b.totalAmountPaise ?? 0;
                  const invNo = b.invoice_number || b.invoiceNumber;
                  const oType = b.order_type || b.orderType || 'WALK_IN';
                  return (
                    <tr key={b.id}>
                      <td><span className="mono-id" style={{ fontWeight: 700 }}>{invNo}</span></td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        <div>{dt.date}</div>
                        <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>
                      </td>
                      <td><span className="pill">{ORDER_TYPE_LABELS[oType] || oType}</span></td>
                      <td>{b.customer_name || b.customerName || 'Walk-In'}</td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{fmtInrPaise(total)}</td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: due > 0 ? '#B44332' : '#5D7260' }}>
                        {fmtInrPaise(due)}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => openReprint(b.id)}>
                          <Printer size={13} /> Reprint
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {recentBills.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--pos-muted)' }}>
                      No bills recorded at {godownName} yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {previewInvoice && (
        <ModalCard
          open={true}
          onClose={() => setPreviewInvoice(null)}
          size="md"
          title={`Invoice ${previewInvoice.invoice_number || previewInvoice.invoiceNumber}`}
          subtitle={`${godownName} · ${fmtDateTwoLine(previewInvoice.created_at || previewInvoice.createdAt).date}`}
          icon={<Printer size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setPreviewInvoice(null)}>Close</button>
              <button type="button" className="btn btn-primary" onClick={() => printThermalBill(previewInvoice)}>
                <Printer size={14} /> Print Thermal 80mm
              </button>
            </>
          }
        >
          <div className="card" style={{ padding: 14, display: 'grid', gap: 8, fontSize: 13 }}>
            <div><strong>Customer:</strong> {previewInvoice.customer_name || previewInvoice.customerName}</div>
            <div><strong>Total:</strong> {fmtInrPaise(previewInvoice.total_amount_paise ?? previewInvoice.totalAmountPaise)}</div>
            <div><strong>Paid:</strong> {fmtInrPaise(previewInvoice.paid_amount_paise ?? previewInvoice.paidAmountPaise)}</div>
            <div><strong>Due:</strong> {fmtInrPaise(previewInvoice.due_amount_paise ?? previewInvoice.dueAmountPaise)}</div>
          </div>
        </ModalCard>
      )}
    </div>
  );
}
