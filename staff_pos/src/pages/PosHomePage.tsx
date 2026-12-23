import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  FileText,
  Printer,
  RotateCcw,
  ShoppingCart,
  Truck,
} from 'lucide-react';
import {
  formatPaise,
  staffPosApi,
  type CustomerDueSummaryItem,
  type InvoiceRecord,
} from '../services/api';
import { printPosInvoice } from '../utils/printBill';

export type PosLauncherAction = 'walk_in' | 'delivery' | 'dues' | 'invoices';

interface PosHomePageProps {
  token: string;
  staffName: string;
  godownLabel?: string;
  onNavigate: (action: PosLauncherAction) => void;
}

function getIstDateKey(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string'
    ? new Date(isoOrDate.includes('T') ? isoOrDate : isoOrDate.replace(' ', 'T') + 'Z')
    : isoOrDate;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export function PosHomePage({
  token,
  staffName,
  godownLabel,
  onNavigate,
}: PosHomePageProps) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [dueCustomers, setDueCustomers] = useState<CustomerDueSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      staffPosApi.listInvoices(token).catch(() => ({ invoices: [] as InvoiceRecord[] })),
      staffPosApi.getDueSummary(token).catch(() => ({ customers: [] as CustomerDueSummaryItem[] })),
    ])
      .then(([invRes, dueRes]) => {
        if (!active) return;
        setInvoices(invRes.invoices);
        setDueCustomers(dueRes.customers.filter((c) => c.currentDuePaise > 0));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  const stats = useMemo(() => {
    const todayKey = getIstDateKey(new Date());
    const todaysInvoices = invoices.filter((inv) => getIstDateKey(inv.created_at) === todayKey);
    const todaysCollectionPaise = todaysInvoices.reduce(
      (sum, inv) => sum + (inv.paid_amount_paise || 0),
      0
    );
    const totalPendingDuePaise = dueCustomers.reduce(
      (sum, c) => sum + (c.currentDuePaise || 0),
      0
    );
    return {
      todaysBillsCount: todaysInvoices.length,
      todaysCollectionPaise,
      pendingDuesCount: dueCustomers.length,
      totalPendingDuePaise,
    };
  }, [invoices, dueCustomers]);

  const recentBills = useMemo(() => invoices.slice(0, 4), [invoices]);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  const cards = [
    {
      id: 'walk_in' as const,
      title: 'New Walk-In Bill',
      helper: 'Fast counter checkout with visual SKU picker, split Cash/UPI, lock & print.',
      accent: 'var(--pos-navy)',
      softBg: 'rgba(26, 46, 64, 0.08)',
      icon: <ShoppingCart size={24} color="#FFFFFF" />,
      badge: null,
    },
    {
      id: 'delivery' as const,
      title: 'Delivery Order',
      helper: 'Opens counter billing pre-set to DELIVERY mode with delivery fee input.',
      accent: 'var(--pos-ochre)',
      softBg: 'rgba(200, 146, 65, 0.14)',
      icon: <Truck size={24} color="#FFFFFF" />,
      badge: null,
    },
    {
      id: 'dues' as const,
      title: 'Collect Due',
      helper: 'Customer lookup, Previous Due snapshot, partial Cash/UPI installment & receipt print.',
      accent: 'var(--pos-due)',
      softBg: 'rgba(180, 67, 50, 0.12)',
      icon: <Banknote size={24} color="#FFFFFF" />,
      badge:
        stats.pendingDuesCount > 0
          ? `${stats.pendingDuesCount} pending`
          : null,
    },
    {
      id: 'invoices' as const,
      title: 'Recent Bills & Returns',
      helper: 'Lookup locked invoices to reprint receipts or process full/partial returns with restock.',
      accent: 'var(--pos-steel)',
      softBg: 'rgba(75, 107, 136, 0.12)',
      icon: <RotateCcw size={24} color="#FFFFFF" />,
      badge: null,
    },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* COMPACT NAVY HERO STRIP */}
      <section
        style={{
          background: 'var(--pos-navy)',
          color: '#FFFFFF',
          borderRadius: 18,
          padding: '20px 24px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          boxShadow: '0 8px 24px rgba(26, 46, 64, 0.16)',
        }}
      >
        <div>
          <div
            style={{
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--pos-sand)',
              fontWeight: 700,
              marginBottom: 4,
            }}
          >
            SHIFT COMMAND LAUNCHER {godownLabel ? `· ${godownLabel}` : ''}
          </div>
          <div style={{ fontSize: 20, fontWeight: 800 }}>
            {greeting}, {staffName}
          </div>
          <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 3 }}>
            Select a task card below or use the top navigation bar to switch views.
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 12,
          }}
          className="tabular"
        >
          <div
            style={{
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.14)',
              borderRadius: 12,
              padding: '10px 16px',
              minWidth: 132,
            }}
          >
            <div style={{ fontSize: 10, color: 'var(--pos-sand)', fontWeight: 600 }}>
              TODAY&apos;S BILLS
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>
              {loading ? '—' : stats.todaysBillsCount}
            </div>
          </div>

          <div
            style={{
              background: 'rgba(93, 114, 96, 0.28)',
              border: '1px solid rgba(93, 114, 96, 0.55)',
              borderRadius: 12,
              padding: '10px 16px',
              minWidth: 165,
            }}
          >
            <div style={{ fontSize: 10, color: '#CDE0CF', fontWeight: 600 }}>
              TODAY&apos;S COLLECTION
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>
              {loading ? '—' : formatPaise(stats.todaysCollectionPaise)}
            </div>
          </div>

          <div
            style={{
              background: 'rgba(180, 67, 50, 0.26)',
              border: '1px solid rgba(180, 67, 50, 0.55)',
              borderRadius: 12,
              padding: '10px 16px',
              minWidth: 155,
            }}
          >
            <div style={{ fontSize: 10, color: '#F7C9C2', fontWeight: 600 }}>
              PENDING DUES
            </div>
            <div style={{ fontSize: 20, fontWeight: 800, marginTop: 2 }}>
              {loading ? '—' : `${stats.pendingDuesCount} accts`}
            </div>
          </div>
        </div>
      </section>

      {/* 2x2 BIG BENTO ACTION CARDS */}
      <section className="bento-grid">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            className="bento-card"
            onClick={() => onNavigate(card.id)}
            style={{
              borderTop: `4px solid ${card.accent}`,
              minHeight: 152,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                justifyContent: 'space-between',
                gap: 12,
                width: '100%',
              }}
            >
              <div
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 14,
                  background: card.accent,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                  boxShadow: '0 4px 12px rgba(26, 46, 64, 0.16)',
                }}
              >
                {card.icon}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                {card.badge && (
                  <span
                    className="pill pill-due tabular"
                    style={{ fontSize: 11, fontWeight: 700 }}
                  >
                    {card.badge}
                  </span>
                )}
                <span
                  style={{
                    background: card.softBg,
                    color: card.accent,
                    borderRadius: 8,
                    padding: '5px 10px',
                    fontSize: 11.5,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  Open
                  <ArrowRight size={13} />
                </span>
              </div>
            </div>

            <div>
              <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 6 }}>
                {card.title}
              </div>
              <div style={{ fontSize: 12, color: 'var(--pos-muted)', lineHeight: 1.5 }}>
                {card.helper}
              </div>
            </div>
          </button>
        ))}
      </section>

      {/* RECENT BILLS TICKER */}
      <section className="card" style={{ padding: '14px 18px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 10,
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
            <FileText size={15} color="var(--pos-steel)" />
            Recent Locked Bills
          </div>
          <button
            type="button"
            className="btn btn-soft"
            style={{ padding: '5px 10px', fontSize: 11 }}
            onClick={() => onNavigate('invoices')}
          >
            View All
          </button>
        </div>

        {recentBills.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--pos-muted)', padding: '6px 0' }}>
            {loading ? 'Loading recent bills...' : 'No locked bills recorded yet today.'}
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))',
              gap: 10,
            }}
          >
            {recentBills.map((inv) => (
              <div
                key={inv.id}
                style={{
                  background: 'var(--pos-bg)',
                  border: '1px solid var(--pos-border)',
                  borderRadius: 10,
                  padding: '10px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="tabular" style={{ fontWeight: 800, fontSize: 12 }}>
                    {inv.invoice_number}
                  </div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--pos-muted)',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {inv.customer_name || 'Walk-in'} ·{' '}
                    <span className="tabular" style={{ fontWeight: 700, color: 'var(--pos-charcoal)' }}>
                      {formatPaise(inv.total_amount_paise)}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn"
                  style={{ padding: '5px 9px', fontSize: 11, flexShrink: 0 }}
                  onClick={() => printPosInvoice(inv)}
                  title="Reprint Receipt"
                >
                  <Printer size={12} />
                  Reprint
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
