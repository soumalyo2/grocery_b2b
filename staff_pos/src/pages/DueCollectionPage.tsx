import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Banknote, CheckCircle2, Printer, RotateCcw, Search, WifiOff } from 'lucide-react';
import { rupeesInputToPaise, staffPosApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import {
  ACCOUNT_TYPE_LABELS,
  fmtDateIn,
  fmtDateTwoLine,
  fmtInrPaise,
  PAYMENT_MODE_LABELS,
} from '../utils/formatters';
import { printDueReceiptV2 } from '../utils/printBill';

function daysAgoLabel(raw?: string | null): string {
  if (!raw) return '';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const ms = Date.now() - new Date(norm).getTime();
  const days = Math.max(0, Math.floor(ms / (1000 * 60 * 60 * 24)));
  return days === 0 ? 'Today' : `${days}d ago`;
}

export function DueCollectionPage({
  token,
  godownName,
  refreshSignal,
  sseConnected = true,
  initialCustomerId,
  onDataChanged,
}: {
  token: string;
  godownName: string;
  refreshSignal?: number;
  sseConnected?: boolean;
  initialCustomerId?: string;
  onDataChanged?: () => void;
}) {
  const [tab, setTab] = useState<'customers' | 'receipts'>('customers');
  const [customers, setCustomers] = useState<any[]>([]);
  const [kpis, setKpis] = useState({
    customersWithDues: 0,
    totalOpenBills: 0,
    totalPendingDuesPaise: 0,
    collectedTodayPaise: 0,
  });

  // Tab 1 filters & pagination
  const [search, setSearch] = useState('');
  const [accountTypeFilter, setAccountTypeFilter] = useState('');
  const [sortBy, setSortBy] = useState<'highest_due' | 'oldest_bill' | 'name'>('highest_due');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  // Tab 2 (Recent Collections)
  const [receipts, setReceipts] = useState<any[]>([]);
  const [rcpSearch, setRcpSearch] = useState('');
  const [rcpMode, setRcpMode] = useState('');
  const [rcpDate, setRcpDate] = useState('');
  const [rcpPage, setRcpPage] = useState(1);
  const [rcpPageSize, setRcpPageSize] = useState(15);
  const [rcpTotal, setRcpTotal] = useState(0);
  const [rcpPages, setRcpPages] = useState(1);
  const [viewReceiptModal, setViewReceiptModal] = useState<any | null>(null);

  // Collect Payment ModalCard state
  const [collectTarget, setCollectTarget] = useState<{ customer: any; items: any[] } | null>(null);
  const [allocationMode, setAllocationMode] = useState<'SPECIFIC' | 'FIFO'>('SPECIFIC');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE' | 'SPLIT'>('CASH');
  const [amountInput, setAmountInput] = useState('');
  const [refNo, setRefNo] = useState('');
  const [splitCashInput, setSplitCashInput] = useState('');
  const [splitUpiInput, setSplitUpiInput] = useState('');
  const [splitUpiRef, setSplitUpiRef] = useState('');
  const [note, setNote] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receiptConfirmed, setReceiptConfirmed] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    try {
      const res = await staffPosApi.getDuesCustomers(token);
      setCustomers(res.items || []);
      if (res.kpis) setKpis(res.kpis);
    } catch {
      // ignore
    }
  }, [token]);

  const loadReceipts = useCallback(async () => {
    try {
      const res = await staffPosApi.listDueReceipts(token, {
        search: rcpSearch.trim() || undefined,
        mode: rcpMode || undefined,
        dateFrom: rcpDate || undefined,
        dateTo: rcpDate || undefined,
        page: rcpPage,
        limit: rcpPageSize,
      });
      setReceipts(res.items || []);
      setRcpTotal(res.pagination?.total || 0);
      setRcpPages(res.pagination?.total_pages || 1);
    } catch {
      // ignore
    }
  }, [token, rcpSearch, rcpMode, rcpDate, rcpPage, rcpPageSize]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers, refreshSignal]);

  useEffect(() => {
    if (tab === 'receipts') void loadReceipts();
  }, [tab, loadReceipts, refreshSignal]);

  const openCollectModal = useCallback(
    async (customerId: string) => {
      setError(null);
      setReceiptConfirmed(null);
      setIdempotencyKey(crypto.randomUUID ? crypto.randomUUID() : `due-${customerId}-${Date.now()}`);
      try {
        const res = await staffPosApi.getCustomerOpenDueItems(token, customerId);
        setCollectTarget(res);
        setAllocationMode('SPECIFIC');
        setSelectedItemId(res.items[0]?.id || '');
        setPaymentMode('CASH');
        setAmountInput('');
        setRefNo('');
        setSplitCashInput('');
        setSplitUpiInput('');
        setSplitUpiRef('');
        setNote('');
      } catch (e: any) {
        setError(e?.message || 'Could not load open bills');
      }
    },
    [token]
  );

  useEffect(() => {
    if (initialCustomerId) {
      void openCollectModal(initialCustomerId);
    }
  }, [initialCustomerId, openCollectModal]);

  const filteredCustomers = useMemo(() => {
    const out = customers.filter((c) => {
      if (accountTypeFilter && c.accountType !== accountTypeFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          c.shopName.toLowerCase().includes(q) ||
          (c.ownerName || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.customerCode || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
    out.sort((a, b) => {
      if (sortBy === 'oldest_bill') return String(a.oldestDueDate || '').localeCompare(String(b.oldestDueDate || ''));
      if (sortBy === 'name') return a.shopName.localeCompare(b.shopName);
      return b.totalPendingDuePaise - a.totalPendingDuePaise;
    });
    return out;
  }, [customers, search, accountTypeFilter, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [search, accountTypeFilter, sortBy, pageSize]);

  useEffect(() => {
    setRcpPage(1);
  }, [rcpSearch, rcpMode, rcpDate, rcpPageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredCustomers.length / pageSize));
  const pagedCustomers = filteredCustomers.slice((page - 1) * pageSize, page * pageSize);

  const selectedItem = collectTarget?.items.find((i) => i.id === selectedItemId) || collectTarget?.items[0] || null;
  const maxAllowedPaise =
    allocationMode === 'SPECIFIC'
      ? selectedItem?.dueAmountPaise ?? 0
      : collectTarget?.customer.totalPendingDuePaise ?? 0;

  const totalPayPaise =
    paymentMode === 'SPLIT'
      ? rupeesInputToPaise(splitCashInput) + rupeesInputToPaise(splitUpiInput)
      : rupeesInputToPaise(amountInput);

  const fifoPreview = useMemo(() => {
    if (!collectTarget || allocationMode !== 'FIFO' || totalPayPaise <= 0) return [];
    let rem = totalPayPaise;
    const out: any[] = [];
    for (const it of collectTarget.items) {
      if (rem <= 0) break;
      const apply = Math.min(rem, it.dueAmountPaise);
      if (apply > 0) {
        out.push({
          refNo: it.refNo,
          applyPaise: apply,
          afterDuePaise: it.dueAmountPaise - apply,
        });
        rem -= apply;
      }
    }
    return out;
  }, [collectTarget, allocationMode, totalPayPaise]);

  const handleRecordPayment = async () => {
    if (!collectTarget) return;
    if (!(totalPayPaise > 0) || totalPayPaise > maxAllowedPaise) {
      setError('Enter a valid payment amount within the allowed due');
      return;
    }

    const payments: any[] = [];
    if (paymentMode === 'SPLIT') {
      const cashP = rupeesInputToPaise(splitCashInput);
      const upiP = rupeesInputToPaise(splitUpiInput);
      if (cashP > 0) payments.push({ payment_mode: 'CASH', amount_paise: cashP });
      if (upiP > 0) {
        if (!splitUpiRef.trim()) {
          setError('UPI Ref / UTR is required for the UPI leg');
          return;
        }
        payments.push({ payment_mode: 'UPI', amount_paise: upiP, reference_no: splitUpiRef.trim() });
      }
    } else {
      if (paymentMode !== 'CASH' && !refNo.trim()) {
        setError(`Reference / UTR No. is required for ${PAYMENT_MODE_LABELS[paymentMode]}`);
        return;
      }
      payments.push({
        payment_mode: paymentMode,
        amount_paise: totalPayPaise,
        reference_no: paymentMode === 'CASH' ? undefined : refNo.trim(),
      });
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await staffPosApi.collectDue(token, {
        customer_id: collectTarget.customer.customerId,
        allocation_mode: allocationMode,
        target_id: allocationMode === 'SPECIFIC' ? selectedItem?.id : undefined,
        idempotency_key: idempotencyKey,
        note: note.trim() || undefined,
        payments,
      });
      setReceiptConfirmed(res.receipt);
      await loadCustomers();
      onDataChanged?.();
    } catch (e: any) {
      setError(e?.message || 'Payment collection failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Collect Due</h2>
        <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 2 }}>
          Collect partial, full, or split Cash/UPI payments for {godownName} customers and print receipts.
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>CUSTOMERS WITH DUES</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{kpis.customersWithDues}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>TOTAL OPEN BILLS</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{kpis.totalOpenBills}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #B44332' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>TOTAL PENDING DUES</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#B44332' }}>
            {fmtInrPaise(kpis.totalPendingDuesPaise)}
          </div>
        </div>
        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #5D7260' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>COLLECTED TODAY</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#2D6A3E' }}>
            {fmtInrPaise(kpis.collectedTodayPaise)}
          </div>
        </div>
      </div>

      {/* 2 Underline Tabs */}
      <div style={{ display: 'flex', gap: 20, borderBottom: '1px solid var(--pos-border)' }}>
        <button
          type="button"
          onClick={() => setTab('customers')}
          style={{
            padding: '8px 4px',
            background: 'none',
            border: 'none',
            borderBottom: tab === 'customers' ? '2px solid #1A2E40' : '2px solid transparent',
            fontWeight: tab === 'customers' ? 800 : 600,
            color: tab === 'customers' ? 'var(--pos-charcoal)' : 'var(--pos-muted)',
            cursor: 'pointer',
          }}
        >
          Customers With Dues ({customers.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('receipts')}
          style={{
            padding: '8px 4px',
            background: 'none',
            border: 'none',
            borderBottom: tab === 'receipts' ? '2px solid #1A2E40' : '2px solid transparent',
            fontWeight: tab === 'receipts' ? 800 : 600,
            color: tab === 'receipts' ? 'var(--pos-charcoal)' : 'var(--pos-muted)',
            cursor: 'pointer',
          }}
        >
          Recent Collections
        </button>
      </div>

      {tab === 'customers' && (
        <>
          <div className="card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: '1 1 240px' }}>
              <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
              <input className="input" style={{ width: '100%', paddingLeft: 32 }} placeholder="Search shop, owner, phone, or customer code..." value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <select className="select" value={accountTypeFilter} onChange={(e) => setAccountTypeFilter(e.target.value)}>
              <option value="">All Account Types</option>
              <option value="REGULAR_B2B">Regular B2B</option>
              <option value="CREDIT_B2B">Credit B2B</option>
              <option value="WALKIN_CASH">Walk-In Cash</option>
              <option value="HORECA">HoReCa</option>
            </select>
            <select className="select" value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
              <option value="highest_due">Sort: Highest Due</option>
              <option value="oldest_bill">Sort: Oldest Unpaid Bill</option>
              <option value="name">Sort: Shop Name A–Z</option>
            </select>
            {(search || accountTypeFilter) && (
              <button type="button" onClick={() => { setSearch(''); setAccountTypeFilter(''); }} style={{ background: 'none', border: 'none', color: '#4B6B88', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <RotateCcw size={13} /> Clear
              </button>
            )}
          </div>

          <div className="table-card">
            <div className="table-scroll">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>CODE</th>
                    <th>CUSTOMER</th>
                    <th>TYPE</th>
                    <th>OPEN ITEMS</th>
                    <th style={{ textAlign: 'right' }}>CREDIT LIMIT</th>
                    <th style={{ textAlign: 'right' }}>TOTAL PENDING DUE</th>
                    <th>OLDEST DUE DATE</th>
                    <th style={{ textAlign: 'right' }}>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedCustomers.map((c) => (
                    <tr key={c.customerId}>
                      <td><span className="mono-id" style={{ fontSize: 11.5, fontWeight: 700 }}>{c.customerCode || '—'}</span></td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{c.shopName}</div>
                        <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                          {c.phone}
                          {c.phoneInvalid && (
                            <span title="Invalid mobile format — update in Hub Customers" style={{ marginLeft: 5, color: '#9A5D08' }}>
                              <AlertTriangle size={12} style={{ verticalAlign: 'middle' }} />
                            </span>
                          )}
                        </div>
                      </td>
                      <td><span className="pill">{ACCOUNT_TYPE_LABELS[c.accountType] || c.accountType}</span></td>
                      <td style={{ fontSize: 12.5 }}>
                        {c.openBillsCount} {c.openBillsCount === 1 ? 'Bill' : 'Bills'}
                        {c.hasOpeningBalance ? ' + Opening' : ''}
                      </td>
                      <td className="tabular" style={{ textAlign: 'right', color: 'var(--pos-muted)' }}>
                        {c.creditLimitPaise > 0 ? fmtInrPaise(c.creditLimitPaise) : 'Cash Only'}
                      </td>
                      <td className="tabular" style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => void openCollectModal(c.customerId)}
                          style={{ background: 'none', border: 'none', padding: 0, color: '#B44332', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer' }}
                        >
                          {fmtInrPaise(c.totalPendingDuePaise)}
                        </button>
                      </td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        <div>{fmtDateIn(c.oldestDueDate)}</div>
                        <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{daysAgoLabel(c.oldestDueDate)}</div>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="btn btn-primary" style={{ fontSize: 12, padding: '5px 12px' }} onClick={() => void openCollectModal(c.customerId)}>
                          Collect
                        </button>
                      </td>
                    </tr>
                  ))}
                  {pagedCustomers.length === 0 && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                        No customers with pending dues in {godownName}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-card-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>Showing {pagedCustomers.length} of {filteredCustomers.length} accounts</span>
                <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--pos-border)' }}>
                  {[10, 15, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>« Prev</button>
                <button type="button" className="btn btn-outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next »</button>
              </div>
            </div>
          </div>
        </>
      )}

      {tab === 'receipts' && (
        <>
          <div className="card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <input className="input" style={{ flex: '1 1 220px' }} placeholder="Search Receipt #, customer, phone, or UTR..." value={rcpSearch} onChange={(e) => setRcpSearch(e.target.value)} />
            <select className="select" value={rcpMode} onChange={(e) => setRcpMode(e.target.value)}>
              <option value="">All Payment Modes</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
              <option value="SPLIT">Split (Cash + UPI)</option>
            </select>
            <input className="input" type="date" value={rcpDate} onChange={(e) => setRcpDate(e.target.value)} />
          </div>

          <div className="table-card">
            <div className="table-scroll">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>RECEIPT NO.</th>
                    <th>DATE &amp; TIME</th>
                    <th>CUSTOMER</th>
                    <th>APPLIED TO</th>
                    <th>MODE</th>
                    <th style={{ textAlign: 'right' }}>COLLECTED</th>
                    <th>COLLECTED BY</th>
                    <th style={{ textAlign: 'right' }}>ACTION</th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map((r) => {
                    const dt = fmtDateTwoLine(r.created_at);
                    const applied =
                      r.allocations?.length > 1
                        ? `FIFO · ${r.allocations.length} Bills`
                        : r.allocations?.[0]?.ref_no || '—';
                    const modeLabel =
                      r.payments?.length > 1
                        ? 'Split (Cash + UPI)'
                        : PAYMENT_MODE_LABELS[r.payments?.[0]?.payment_mode] || r.payments?.[0]?.payment_mode;
                    return (
                      <tr key={r.id}>
                        <td><span className="mono-id" style={{ fontWeight: 700 }}>{r.receipt_no}</span></td>
                        <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                          <div>{dt.date}</div>
                          <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 700 }}>{r.shopName}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>{r.customer_phone}</div>
                        </td>
                        <td className="mono-id" style={{ fontSize: 12 }}>{applied}</td>
                        <td><span className="pill">{modeLabel}</span></td>
                        <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: '#2D6A3E' }}>
                          {fmtInrPaise(r.total_amount_paise)}
                        </td>
                        <td style={{ fontSize: 12.5 }}>{r.collected_by_name}</td>
                        <td style={{ textAlign: 'right' }}>
                          <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => setViewReceiptModal(r)}>
                            <Printer size={13} /> Reprint
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {receipts.length === 0 && (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                        No due collection receipts recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="table-card-footer">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>Showing {receipts.length} of {rcpTotal} receipts</span>
                <select value={rcpPageSize} onChange={(e) => setRcpPageSize(Number(e.target.value))} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--pos-border)' }}>
                  {[10, 15, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="btn btn-outline" disabled={rcpPage <= 1} onClick={() => setRcpPage((p) => p - 1)}>« Prev</button>
                <button type="button" className="btn btn-outline" disabled={rcpPage >= rcpPages} onClick={() => setRcpPage((p) => p + 1)}>Next »</button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Collect Payment ModalCard */}
      {collectTarget && (
        <ModalCard
          open={true}
          onClose={() => { setCollectTarget(null); setReceiptConfirmed(null); }}
          size="lg"
          title={receiptConfirmed ? `Receipt ${receiptConfirmed.receipt_no}` : collectTarget.customer.shopName}
          codeBadge={<span className="mono-id pill">{collectTarget.customer.customerCode || 'CUST'}</span>}
          statusPill={
            <span className="pill" style={{ background: '#F9E8E5', color: '#B44332', fontWeight: 700 }}>
              Total Due: {fmtInrPaise(receiptConfirmed ? receiptConfirmed.remaining_due_paise : collectTarget.customer.totalPendingDuePaise)}
            </span>
          }
          subtitle={`${collectTarget.customer.phone} · ${godownName}`}
          icon={<Banknote size={18} />}
          footerRight={
            receiptConfirmed ? (
              <>
                <button type="button" className="btn btn-outline" onClick={() => printDueReceiptV2(receiptConfirmed, '80mm')}>
                  <Printer size={14} /> Print 80mm Receipt
                </button>
                <button type="button" className="btn btn-outline" onClick={() => printDueReceiptV2(receiptConfirmed, 'a4')}>
                  <Printer size={14} /> Print A4
                </button>
                {receiptConfirmed.remaining_due_paise > 0 && (
                  <button type="button" className="btn btn-outline" onClick={() => void openCollectModal(collectTarget.customer.customerId)}>
                    Collect Another
                  </button>
                )}
                <button type="button" className="btn btn-primary" onClick={() => { setCollectTarget(null); setReceiptConfirmed(null); }}>
                  Done
                </button>
              </>
            ) : (
              <>
                <button type="button" className="btn btn-outline" onClick={() => setCollectTarget(null)}>Cancel</button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={submitting || !sseConnected || totalPayPaise <= 0 || totalPayPaise > maxAllowedPaise}
                  onClick={handleRecordPayment}
                >
                  <CheckCircle2 size={14} /> {submitting ? 'Recording...' : 'Record Payment'}
                </button>
              </>
            )
          }
        >
          {receiptConfirmed ? (
            <div className="card" style={{ padding: 18, display: 'grid', gap: 12 }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: '#2D6A3E' }}>
                Payment Recorded Successfully
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10, fontSize: 13 }}>
                <div><span style={{ color: 'var(--pos-muted)' }}>Previous Due:</span> <strong>{fmtInrPaise(receiptConfirmed.previous_due_paise)}</strong></div>
                <div><span style={{ color: 'var(--pos-muted)' }}>Paid Now:</span> <strong style={{ color: '#2D6A3E' }}>{fmtInrPaise(receiptConfirmed.total_amount_paise)}</strong></div>
                <div><span style={{ color: 'var(--pos-muted)' }}>Remaining Due:</span> <strong style={{ color: '#B44332' }}>{fmtInrPaise(receiptConfirmed.remaining_due_paise)}</strong></div>
              </div>
              <div style={{ fontSize: 12.5 }}>
                <strong>Applied To:</strong>{' '}
                {(receiptConfirmed.allocations || []).map((a: any) => `${a.ref_no} (${fmtInrPaise(a.applied_amount_paise)})`).join(', ')}
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 14 }}>
              {!sseConnected && (
                <div className="pill" style={{ background: '#FBF2E4', color: '#9A5D08', padding: '8px 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <WifiOff size={15} /> Reconnecting... Payment submission is paused until connection restores (your reference key is preserved).
                </div>
              )}
              {error && (
                <div className="pill" style={{ background: '#F9E8E5', color: '#B44332', padding: '8px 12px' }}>
                  {error}
                </div>
              )}

              {/* 1. Allocation Mode */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <strong style={{ fontSize: 13 }}>1. Allocation Mode</strong>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={`btn ${allocationMode === 'SPECIFIC' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setAllocationMode('SPECIFIC')}
                  >
                    Specific Bill / Opening Balance
                  </button>
                  <button
                    type="button"
                    className={`btn ${allocationMode === 'FIFO' ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => setAllocationMode('FIFO')}
                  >
                    Auto-Allocate Oldest First (FIFO)
                  </button>
                </div>

                {allocationMode === 'SPECIFIC' && (
                  <select className="select" style={{ width: '100%' }} value={selectedItemId} onChange={(e) => setSelectedItemId(e.target.value)}>
                    {collectTarget.items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.refNo} ({fmtDateIn(it.createdAt)}) — Due {fmtInrPaise(it.dueAmountPaise)}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* 2. Payment Mode & Amount */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <strong style={{ fontSize: 13 }}>2. Payment Mode &amp; Amount</strong>
                  <button
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: 12, padding: '4px 10px' }}
                    onClick={() => {
                      const val = (maxAllowedPaise / 100).toFixed(2);
                      if (paymentMode === 'SPLIT') {
                        setSplitCashInput(val);
                        setSplitUpiInput('0');
                      } else {
                        setAmountInput(val);
                      }
                    }}
                  >
                    {allocationMode === 'SPECIFIC' ? `Pay Full Bill (${fmtInrPaise(maxAllowedPaise)})` : `Pay All Due (${fmtInrPaise(maxAllowedPaise)})`}
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'SPLIT'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      className={`btn ${paymentMode === m ? 'btn-primary' : 'btn-outline'}`}
                      style={{ fontSize: 12, padding: '6px 12px' }}
                      onClick={() => setPaymentMode(m)}
                    >
                      {PAYMENT_MODE_LABELS[m]}
                    </button>
                  ))}
                </div>

                {paymentMode === 'SPLIT' ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Cash Amount (₹)</label>
                      <input className="input" type="number" step="0.01" min="0" style={{ width: '100%' }} value={splitCashInput} onChange={(e) => setSplitCashInput(e.target.value)} />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>UPI Amount (₹)</label>
                      <input className="input" type="number" step="0.01" min="0" style={{ width: '100%' }} value={splitUpiInput} onChange={(e) => setSplitUpiInput(e.target.value)} />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>UPI Ref / UTR *</label>
                      <input className="input" style={{ width: '100%' }} value={splitUpiRef} onChange={(e) => setSplitUpiRef(e.target.value)} placeholder="UTR / Txn ID" />
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: paymentMode === 'CASH' ? '1fr' : '1fr 1fr', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Amount (₹) *</label>
                      <input className="input" type="number" step="0.01" min="0.01" style={{ width: '100%' }} value={amountInput} onChange={(e) => setAmountInput(e.target.value)} />
                    </div>
                    {paymentMode !== 'CASH' && (
                      <div>
                        <label style={{ fontSize: 11.5, fontWeight: 700 }}>Reference / UTR No. *</label>
                        <input className="input" style={{ width: '100%' }} value={refNo} onChange={(e) => setRefNo(e.target.value)} placeholder="Required" />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Collection Note (optional)</label>
                  <input className="input" style={{ width: '100%' }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional cashier note" />
                </div>
              </div>

              {/* 3. Live Before -> After Preview */}
              <div className="card" style={{ padding: 14, background: 'var(--bg-inset)', display: 'grid', gap: 6, fontSize: 13 }}>
                <strong>3. Live Before → After Preview</strong>
                {allocationMode === 'SPECIFIC' && selectedItem && (
                  <div>
                    Selected Item Due ({selectedItem.refNo}):{' '}
                    <strong>{fmtInrPaise(selectedItem.dueAmountPaise)}</strong> →{' '}
                    <strong style={{ color: Math.max(0, selectedItem.dueAmountPaise - totalPayPaise) === 0 ? '#2D6A3E' : '#B44332' }}>
                      {fmtInrPaise(Math.max(0, selectedItem.dueAmountPaise - totalPayPaise))}
                      {selectedItem.dueAmountPaise - totalPayPaise === 0 ? ' (Paid in Full)' : ''}
                    </strong>
                  </div>
                )}
                {allocationMode === 'FIFO' && fifoPreview.length > 0 && (
                  <div style={{ display: 'grid', gap: 3 }}>
                    {fifoPreview.map((fp) => (
                      <div key={fp.refNo}>
                        <span className="mono-id">{fp.refNo}</span>: {fmtInrPaise(fp.applyPaise)} →{' '}
                        <strong>{fp.afterDuePaise === 0 ? 'Paid' : `Partial (${fmtInrPaise(fp.afterDuePaise)} left)`}</strong>
                      </div>
                    ))}
                  </div>
                )}
                <div>
                  Total Account Due: <strong>{fmtInrPaise(collectTarget.customer.totalPendingDuePaise)}</strong> →{' '}
                  <strong style={{ color: '#1A2E40' }}>
                    {fmtInrPaise(Math.max(0, collectTarget.customer.totalPendingDuePaise - totalPayPaise))}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </ModalCard>
      )}

      {/* Reprint Receipt ModalCard */}
      {viewReceiptModal && (
        <ModalCard
          open={true}
          onClose={() => setViewReceiptModal(null)}
          size="md"
          title={`Receipt ${viewReceiptModal.receipt_no}`}
          subtitle={`${viewReceiptModal.shopName} · ${fmtDateTwoLine(viewReceiptModal.created_at).date}`}
          icon={<Printer size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => printDueReceiptV2(viewReceiptModal, '80mm')}>
                <Printer size={14} /> Print 80mm
              </button>
              <button type="button" className="btn btn-outline" onClick={() => printDueReceiptV2(viewReceiptModal, 'a4')}>
                <Printer size={14} /> Print A4
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setViewReceiptModal(null)}>Close</button>
            </>
          }
        >
          <div className="card" style={{ padding: 14, display: 'grid', gap: 6, fontSize: 13 }}>
            <div><strong>Previous Due:</strong> {fmtInrPaise(viewReceiptModal.previous_due_paise)}</div>
            <div><strong>Collected:</strong> {fmtInrPaise(viewReceiptModal.total_amount_paise)}</div>
            <div><strong>Remaining Due:</strong> {fmtInrPaise(viewReceiptModal.remaining_due_paise)}</div>
            <div><strong>Collected By:</strong> {viewReceiptModal.collected_by_name}</div>
          </div>
        </ModalCard>
      )}
    </div>
  );
}
