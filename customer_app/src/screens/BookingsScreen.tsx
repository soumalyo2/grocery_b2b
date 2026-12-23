import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  OrderDetailSheet,
  formatBookingStatusLabel,
  getStatusPillColors,
} from '../../components/sheets/OrderDetailSheet';
import { ComplaintThreadSheet } from '../../components/sheets/ComplaintThreadSheet';
import { downloadInvoicePdf, saveOrPrintInvoicePdf } from '../utils/invoicePdf';
import { THEME, formatRupees, formatSalesAndBase } from '../theme';
import { customerApi } from '../../services/api';
import type { Booking, Complaint } from '../../types';

interface Props {
  token: string;
  bookings: Booking[];
  loading: boolean;
  initialTab?: 'active' | 'past' | 'invoices';
  initialBillFilter?: 'all' | 'due' | 'paid';
  onRefresh: () => void;
  onReorder: (booking: Booking) => void;
}

export function BookingsScreen({
  token,
  bookings,
  loading,
  initialTab = 'active',
  initialBillFilter = 'all',
  onRefresh,
  onReorder,
}: Props) {
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [complaintTarget, setComplaintTarget] = useState<Booking | null>(null);
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [billInvoice, setBillInvoice] = useState<any | null>(null);
  const [loadingBillId, setLoadingBillId] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState(false);
  const [detailBooking, setDetailBooking] = useState<Booking | null>(null);
  const [activeTab, setActiveTab] = useState<'active' | 'past' | 'invoices'>(initialTab);
  const [billFilter, setBillFilter] = useState<'all' | 'due' | 'paid'>(initialBillFilter);
  const [posInvoices, setPosInvoices] = useState<any[]>([]);
  const [invoiceDetailsById, setInvoiceDetailsById] = useState<Record<string, any>>({});
  const [expandedPaymentsId, setExpandedPaymentsId] = useState<string | null>(null);
  const [settleTarget, setSettleTarget] = useState<any | null>(null);
  const [settleMethod, setSettleMethod] = useState<'UPI' | 'CASH_PICKUP'>('UPI');
  const [settleRefNote, setSettleRefNote] = useState('');
  const [submittingSettle, setSubmittingSettle] = useState(false);
  const [menuBooking, setMenuBooking] = useState<Booking | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setBillFilter(initialBillFilter);
  }, [initialBillFilter]);

  const loadComplaints = useCallback(async () => {
    try {
      const [cRes, invRes] = await Promise.all([
        customerApi.getComplaints(token),
        customerApi.getMyInvoices(token).catch(() => ({ invoices: [] })),
      ]);
      setComplaints(cRes.complaints);
      setPosInvoices(invRes.invoices || []);
    } catch {
      // ignore background fetch error
    }
  }, [token]);

  useEffect(() => {
    loadComplaints();
  }, [loadComplaints, bookings]);

  const handleSavePdf = async () => {
    if (!billInvoice) return;
    setGeneratingPdf(true);
    try {
      await saveOrPrintInvoicePdf(billInvoice);
    } catch (err: any) {
      Alert.alert('PDF Error', err.message || 'Could not open PDF saver');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadOrSharePdf = async () => {
    if (!billInvoice) return;
    setGeneratingPdf(true);
    try {
      const { uri, shared } = await downloadInvoicePdf(billInvoice);
      if (!shared) {
        Alert.alert('PDF Saved', `Bill PDF generated at:\n${uri}`);
      }
    } catch (err: any) {
      Alert.alert('PDF Error', err.message || 'Could not generate PDF');
    } finally {
      setGeneratingPdf(false);
    }
  };

  const openBill = async (bookingId: string) => {
    setLoadingBillId(bookingId);
    try {
      const res = await customerApi.getBookingInvoice(token, bookingId);
      setBillInvoice(res.invoice);
    } catch (err: any) {
      Alert.alert('Bill Error', err.message || 'Could not load operational bill');
    } finally {
      setLoadingBillId(null);
    }
  };

  const submitCancel = async () => {
    if (!cancelTarget || cancelReason.trim().length < 3) return;
    try {
      await customerApi.requestCancel(token, cancelTarget.id, cancelReason.trim());
      setCancelTarget(null);
      setCancelReason('');
      onRefresh();
    } catch (err: any) {
      Alert.alert('Error', err.message);
    }
  };

  const activeBookings = bookings.filter(
    (b) => !['DELIVERED', 'REJECTED', 'CANCELLED'].includes(b.status)
  );
  const pastBookings = bookings.filter((b) =>
    ['DELIVERED', 'REJECTED', 'CANCELLED'].includes(b.status)
  );

  const dueInvoices = posInvoices.filter((i) => (i.due_amount_paise ?? 0) > 0);
  const paidInvoices = posInvoices.filter((i) => (i.due_amount_paise ?? 0) <= 0);
  const filteredPosInvoices =
    billFilter === 'due' ? dueInvoices : billFilter === 'paid' ? paidInvoices : posInvoices;

  const ensureInvoiceDetail = async (invoiceId: string) => {
    if (invoiceDetailsById[invoiceId]) return invoiceDetailsById[invoiceId];
    const res = await customerApi.getMyInvoice(token, invoiceId);
    setInvoiceDetailsById((prev) => ({ ...prev, [invoiceId]: res.invoice }));
    return res.invoice;
  };

  const toggleExpandPayments = async (invoiceId: string) => {
    if (expandedPaymentsId === invoiceId) {
      setExpandedPaymentsId(null);
      return;
    }
    try {
      await ensureInvoiceDetail(invoiceId);
      setExpandedPaymentsId(invoiceId);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not load installment history');
    }
  };

  const handleDownloadPosBillPdf = async (inv: any) => {
    setLoadingBillId(inv.id);
    try {
      const full = await ensureInvoiceDetail(inv.id);
      const mapped = {
        invoiceReference: full.invoice_number,
        orderNumber: full.invoice_number,
        invoiceDate: full.created_at,
        buyerName: full.customer_name || 'Customer',
        buyerPhone: full.customer_phone || '',
        godownName: full.godown_name || full.branch_name || 'Branch',
        godownCode: '',
        godownAddress: full.branch_name || '',
        orderStatus: full.order_type,
        paymentStatus: full.due_amount_paise > 0 ? 'DUE / PARTIAL' : 'PAID',
        subtotalPaise: full.subtotal_paise,
        deliveryChargePaise: full.delivery_fee_paise || 0,
        totalAmountPaise: full.total_amount_paise,
        items: (full.items || []).map((it: any) => ({
          productName: it.product_name,
          sku: it.sku,
          salesUnit: it.unit_type,
          qty: it.qty,
          baseQtyDisplay: `${it.qty_in_base_unit} base`,
          ratePerSalesUnitPaise: it.unit_price_paise,
          lineTotalPaise: it.line_total_paise,
        })),
        payments: (full.payments || []).map((p: any) => ({
          paymentMode: p.payment_mode,
          amountPaise: p.amount_paise,
          createdAt: p.created_at,
        })),
      };
      await downloadInvoicePdf(mapped);
    } catch (err: any) {
      Alert.alert('PDF Error', err.message || 'Could not generate bill PDF');
    } finally {
      setLoadingBillId(null);
    }
  };

  const handleCopyUpi = () => {
    const upi = 'bulkgrocery.b2b@okicici';
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void navigator.clipboard.writeText(upi);
      }
    } catch {
      // ignore clipboard unavailability
    }
    Alert.alert('UPI ID Copied', `${upi} — paste in your UPI app and enter the UTR below.`);
  };

  const submitSettlementRequest = async () => {
    if (!settleTarget) return;
    setSubmittingSettle(true);
    try {
      const res = await customerApi.requestDueSettlement(token, settleTarget.id, {
        method: settleMethod,
        referenceNote: settleRefNote.trim() || null,
      });
      Alert.alert('Request Sent', res.message || 'Sent to branch staff for verification.');
      setSettleTarget(null);
      setSettleRefNote('');
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not submit settlement request');
    } finally {
      setSubmittingSettle(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Orders & tracking</Text>
        <Text style={styles.sub}>Live status and delivery timeline</Text>
      </View>

      {loading && bookings.length === 0 && posInvoices.length === 0 ? (
        <ActivityIndicator size="large" color={THEME.pear} style={{ marginTop: 40 }} />
      ) : (
        <>
        <View style={styles.segmentTrack}>
          {(
            [
              { id: 'active', label: `Active · ${activeBookings.length}` },
              { id: 'past', label: `Past · ${pastBookings.length}` },
              { id: 'invoices', label: `Bills · ${posInvoices.length}` },
            ] as const
          ).map((t) => {
            const isSel = activeTab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => setActiveTab(t.id)}
                style={[styles.segmentBtn, isSel && styles.segmentBtnActive]}
              >
                <Text style={[styles.segmentText, isSel && styles.segmentTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

      {activeTab === 'invoices' ? (
        <View style={{ flex: 1 }}>
          <View style={styles.billFilterRow}>
            {(
              [
                { id: 'all', label: `All (${posInvoices.length})` },
                { id: 'due', label: `Due Only (${dueInvoices.length})` },
                { id: 'paid', label: `Paid (${paidInvoices.length})` },
              ] as const
            ).map((f) => {
              const active = billFilter === f.id;
              return (
                <TouchableOpacity
                  key={f.id}
                  onPress={() => setBillFilter(f.id)}
                  style={[styles.billFilterPill, active && styles.billFilterPillActive]}
                >
                  <Text style={[styles.billFilterText, active && styles.billFilterTextActive]}>
                    {f.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <FlatList
            data={filteredPosInvoices}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: 16, paddingBottom: 140 }}
            ListEmptyComponent={
              <Text style={{ textAlign: 'center', color: THEME.mutedText, marginTop: 32 }}>
                No bills match this filter.
              </Text>
            }
            renderItem={({ item }) => {
              const hasDue = (item.due_amount_paise ?? 0) > 0;
              const isExpanded = expandedPaymentsId === item.id;
              const payments = invoiceDetailsById[item.id]?.payments ?? [];
              return (
                <View
                  style={[
                    styles.card,
                    hasDue && { borderLeftWidth: 4, borderLeftColor: THEME.tomato, borderColor: '#E9C5BF' },
                  ]}
                >
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontWeight: '800', fontSize: 14, color: THEME.charcoal }}>
                      {item.invoice_number}
                    </Text>
                    <View
                      style={{
                        backgroundColor: hasDue ? '#F5E1DE' : THEME.softSageTint,
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 99,
                      }}
                    >
                      <Text style={{ fontSize: 10.5, fontWeight: '800', color: hasDue ? THEME.tomato : THEME.deepSage }}>
                        {item.order_type}
                      </Text>
                    </View>
                  </View>
                  <Text style={{ fontSize: 11.5, color: THEME.mutedText, marginTop: 3 }}>
                    {new Date(item.created_at).toLocaleDateString('en-IN')} · {item.godown_name || item.branch_name}
                  </Text>

                  <View style={styles.billSummaryGrid}>
                    <View style={styles.billSummaryRow}>
                      <Text style={styles.billSummaryLabel}>Bill Total</Text>
                      <Text style={styles.billSummaryVal}>{formatRupees(item.total_amount_paise)}</Text>
                    </View>
                    <View style={styles.billSummaryRow}>
                      <Text style={styles.billSummaryLabel}>Previous Due</Text>
                      <Text style={styles.billSummaryVal}>{formatRupees(item.previous_due_paise)}</Text>
                    </View>
                    <View style={styles.billSummaryRow}>
                      <Text style={styles.billSummaryLabel}>Paid So Far</Text>
                      <Text style={[styles.billSummaryVal, { color: THEME.deepSage }]}>
                        {formatRupees(item.paid_amount_paise)}
                      </Text>
                    </View>
                    <View style={styles.billSummaryRow}>
                      <Text style={[styles.billSummaryLabel, { fontWeight: '800', color: THEME.charcoal }]}>
                        Remaining Due
                      </Text>
                      <Text
                        style={[
                          styles.billSummaryVal,
                          { fontWeight: '800', color: hasDue ? THEME.tomato : THEME.deepSage },
                        ]}
                      >
                        {formatRupees(item.due_amount_paise)}
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 }}
                    onPress={() => void toggleExpandPayments(item.id)}
                  >
                    <Ionicons
                      name={isExpanded ? 'chevron-up' : 'chevron-down'}
                      size={14}
                      color={THEME.amberActiveIcon}
                    />
                    <Text style={{ fontSize: 12, fontWeight: '700', color: THEME.amberActiveIcon }}>
                      {isExpanded ? 'Hide Installment History' : 'Installment History'}
                    </Text>
                  </TouchableOpacity>

                  {isExpanded && (
                    <View style={styles.installmentBox}>
                      {payments.length === 0 ? (
                        <Text style={{ fontSize: 11.5, color: THEME.mutedText }}>
                          No payments recorded yet.
                        </Text>
                      ) : (
                        payments.map((p: any) => (
                          <View key={p.id} style={styles.installmentRow}>
                            <Text style={{ fontSize: 11.5, color: THEME.charcoal, fontWeight: '600' }}>
                              {p.payment_mode} · {new Date(p.created_at).toLocaleDateString('en-IN')}
                            </Text>
                            <Text style={{ fontSize: 11.5, fontWeight: '800', color: THEME.deepSage }}>
                              {formatRupees(p.amount_paise)}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  )}

                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                    <TouchableOpacity
                      style={[styles.outlineDetailsBtn, { flex: 1 }]}
                      onPress={() => void handleDownloadPosBillPdf(item)}
                      disabled={loadingBillId === item.id}
                    >
                      <Text style={styles.outlineDetailsBtnText}>
                        {loadingBillId === item.id ? 'Generating...' : 'Download PDF'}
                      </Text>
                    </TouchableOpacity>
                    {hasDue && (
                      <TouchableOpacity
                        style={[styles.primaryTrackBtn, { flex: 1 }]}
                        onPress={() => {
                          setSettleTarget(item);
                          setSettleMethod('UPI');
                          setSettleRefNote('');
                        }}
                      >
                        <Text style={styles.primaryTrackBtnText}>Pay / Settle Due</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            }}
          />
        </View>
      ) : (
      <FlatList
          data={activeTab === 'active' ? activeBookings : pastBookings}
          keyExtractor={(b) => b.id}
          refreshing={loading}
          onRefresh={onRefresh}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="receipt-outline" size={40} color={THEME.mutedText} />
              <Text style={styles.emptyTitle}>
                {activeTab === 'active' ? 'No active orders' : 'No past orders yet'}
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const isDelivered = item.status === 'DELIVERED';
            const isNeutral =
              item.status === 'CANCELLATION_REQUESTED' ||
              item.status === 'CANCELLED' ||
              item.status === 'REJECTED';
            const stripBg = isDelivered
              ? THEME.softSageTint
              : isNeutral
                ? '#F2EFE9'
                : THEME.softAmberTint;
            const stripFg = isDelivered
              ? THEME.deepSage
              : isNeutral
                ? THEME.mutedText
                : THEME.amberActiveIcon;
            const isActiveOrder = !['DELIVERED', 'REJECTED', 'CANCELLED'].includes(item.status);
            const activeStepIdx =
              item.status === 'OUT_FOR_DELIVERY' || item.status === 'VEHICLE_ASSIGNED'
                ? 3
                : item.status === 'PREPARING' || item.status === 'PACKED'
                  ? 2
                  : item.status === 'ACCEPTED'
                    ? 1
                    : 0;
            const complaintCount = complaints.filter((c) => c.bookingId === item.id).length;

            return (
            <View style={[styles.card, { padding: 0, overflow: 'hidden' }]}>
              <View style={[styles.statusStrip, { backgroundColor: stripBg }]}>
                <Ionicons
                  name={
                    isDelivered
                      ? 'checkmark-circle'
                      : isNeutral
                        ? 'alert-circle'
                        : 'cube-outline'
                  }
                  size={15}
                  color={stripFg}
                />
                <Text style={[styles.statusStripText, { color: stripFg }]}>
                  {formatBookingStatusLabel(item.status)}
                </Text>
              </View>

              <View style={{ padding: 14 }}>
                <View style={styles.cardTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.bookingNum}>{item.bookingNumber}</Text>
                    <Text style={styles.dateText}>
                      {new Date(item.createdAt).toLocaleString('en-IN')} · {item.locationName}
                    </Text>
                  </View>
                  {complaintCount > 0 && (
                    <View style={[styles.badge, { backgroundColor: THEME.softSageTint }]}>
                      <Text style={[styles.badgeText, { color: THEME.deepSage }]}>
                        Support ({complaintCount})
                      </Text>
                    </View>
                  )}
                </View>

                {isActiveOrder && (
                  <View style={{ flexDirection: 'row', gap: 5, marginBottom: 12 }}>
                    {[0, 1, 2, 3, 4].map((idx) => (
                      <View
                        key={idx}
                        style={{
                          flex: 1,
                          height: 5,
                          borderRadius: 99,
                          backgroundColor:
                            idx < activeStepIdx
                              ? THEME.deepSage
                              : idx === activeStepIdx
                                ? THEME.pear
                                : THEME.progressEmpty,
                        }}
                      />
                    ))}
                  </View>
                )}

                {item.vehicleNumber && (
                  <View style={styles.dispatchBox}>
                    <Ionicons name="bus" size={14} color={THEME.deepSage} />
                    <Text style={styles.dispatchText}>
                      Vehicle: {item.vehicleNumber} • Driver: {item.driverName} ({item.driverPhone})
                    </Text>
                  </View>
                )}

                <View style={styles.itemsBox}>
                  {item.items.map((line) => (
                    <View key={line.id} style={styles.itemRow}>
                      <Text style={styles.itemName} numberOfLines={1}>
                        {line.productNameSnapshot} ({formatSalesAndBase(line.qty, line.salesUnitSnapshot, line.conversionFactorMillisSnapshot, line.baseUnitSnapshot)})
                      </Text>
                      <Text style={styles.itemPrice}>{formatRupees(line.lineTotalPaise)}</Text>
                    </View>
                  ))}
                </View>

                {item.status === 'REJECTED' && item.rejectionReason && (
                  <View style={styles.rejectBox}>
                    <Text style={styles.rejectLabel}>Rejection Reason: {item.rejectionReason}</Text>
                  </View>
                )}

                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>
                    Total (incl. {formatRupees(item.deliveryChargePaise)} delivery)
                  </Text>
                  <Text style={styles.totalVal}>{formatRupees(item.grandTotalPaise)}</Text>
                </View>

                <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                  <TouchableOpacity
                    style={[
                      isActiveOrder ? styles.primaryTrackBtn : styles.outlineDetailsBtn,
                      { flex: 1 },
                    ]}
                    onPress={() => setDetailBooking(item)}
                  >
                    <Text
                      style={
                        isActiveOrder ? styles.primaryTrackBtnText : styles.outlineDetailsBtnText
                      }
                    >
                      {isActiveOrder ? 'Track order' : 'View details'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.overflowBtn}
                    onPress={() => setMenuBooking(item)}
                    accessibilityLabel="More order actions"
                  >
                    <Ionicons name="ellipsis-horizontal" size={18} color={THEME.charcoal} />
                  </TouchableOpacity>
                </View>
              </View>
            </View>
            );
          }}
        />
      )}
      </>
      )}

      <Modal visible={cancelTarget !== null} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Request Cancellation ({cancelTarget?.bookingNumber})</Text>
            <TextInput
              style={styles.input}
              placeholder="Reason for cancellation..."
              placeholderTextColor="#6B7280"
              value={cancelReason}
              onChangeText={setCancelReason}
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <TouchableOpacity style={styles.modalBtn} onPress={submitCancel}><Text style={styles.modalBtnText}>Submit</Text></TouchableOpacity>
              <TouchableOpacity style={styles.modalCancel} onPress={() => setCancelTarget(null)}>
                <Text style={{ color: THEME.charcoal, fontWeight: '700' }}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <ComplaintThreadSheet
        token={token}
        booking={complaintTarget}
        complaints={
          complaintTarget ? complaints.filter((c) => c.bookingId === complaintTarget.id) : []
        }
        onClose={() => setComplaintTarget(null)}
        onUpdated={() => {
          loadComplaints();
          onRefresh();
        }}
      />

      <Modal visible={billInvoice !== null} transparent animationType="slide" onRequestClose={() => setBillInvoice(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { maxHeight: '85%' }]}>
            {billInvoice && (
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <View>
                    <Text style={styles.modalTitle}>OPERATIONAL BILL</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: THEME.sageDeep }}>
                      {billInvoice.invoiceReference}
                    </Text>
                  </View>
                  <TouchableOpacity style={styles.modalCancel} onPress={() => setBillInvoice(null)}>
                    <Text style={{ color: THEME.charcoal, fontWeight: '700' }}>Close</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.billNotice}>
                  <Text style={styles.billNoticeText}>
                    Operational order bill — GST / e-Way Bill is not configured in this demo backend.
                  </Text>
                </View>

                <View style={styles.billSection}>
                  <Text style={styles.billLabel}>Supplier Godown</Text>
                  <Text style={styles.billVal}>{billInvoice.godownName} ({billInvoice.godownCode})</Text>
                  <Text style={styles.billSub}>{billInvoice.godownAddress}</Text>
                </View>

                <View style={styles.billSection}>
                  <Text style={styles.billLabel}>Buyer / Delivery</Text>
                  <Text style={styles.billVal}>{billInvoice.buyerShopName} · {billInvoice.buyerPhone}</Text>
                  <Text style={styles.billSub}>{billInvoice.deliveryAddress}</Text>
                </View>

                <View style={styles.billSection}>
                  <Text style={styles.billLabel}>Line Items</Text>
                  {billInvoice.items.map((line: any, idx: number) => (
                    <View key={`${line.sku}-${idx}`} style={styles.billLine}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.billVal}>{line.productName}</Text>
                        <Text style={styles.billSub}>
                          {line.sku} · {line.salesQty} {line.salesUnit} ({line.baseQtyFormatted} {line.baseUnit}) @ ₹{line.unitPriceInr}
                        </Text>
                      </View>
                      <Text style={styles.billVal}>₹{line.lineTotalInr}</Text>
                    </View>
                  ))}
                </View>

                <View style={styles.billTotals}>
                  <View style={styles.billLine}>
                    <Text style={styles.billSub}>Subtotal</Text>
                    <Text style={styles.billVal}>₹{billInvoice.subtotalInr}</Text>
                  </View>
                  <View style={styles.billLine}>
                    <Text style={styles.billSub}>Delivery ({billInvoice.totalWeightKg} kg)</Text>
                    <Text style={styles.billVal}>₹{billInvoice.deliveryChargeInr}</Text>
                  </View>
                  <View style={styles.billLine}>
                    <Text style={styles.billSub}>GST / Statutory Tax</Text>
                    <Text style={styles.billSub}>Not configured</Text>
                  </View>
                  <View style={[styles.billLine, { borderTopWidth: 1, borderTopColor: THEME.border, paddingTop: 6, marginTop: 4 }]}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.charcoal }}>Grand Total</Text>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: THEME.forest }}>₹{billInvoice.totalAmountInr}</Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
                  <TouchableOpacity
                    style={[styles.pdfBtn, generatingPdf && { opacity: 0.7 }]}
                    onPress={handleSavePdf}
                    disabled={generatingPdf}
                  >
                    <Ionicons name="download-outline" size={16} color={THEME.pearText} />
                    <Text style={styles.pdfBtnText}>
                      {generatingPdf ? 'Preparing...' : 'Download PDF'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.shareBtn, generatingPdf && { opacity: 0.7 }]}
                    onPress={handleDownloadOrSharePdf}
                    disabled={generatingPdf}
                  >
                    <Ionicons name="share-social-outline" size={16} color={THEME.sageDeep} />
                    <Text style={styles.shareBtnText}>Share</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <OrderDetailSheet
        booking={detailBooking}
        onClose={() => setDetailBooking(null)}
        onViewBill={(b) => openBill(b.id)}
        onReorder={onReorder}
      />

      {/* PAY / SETTLE DUE BOTTOM SHEET */}
      <Modal
        visible={settleTarget !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setSettleTarget(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setSettleTarget(null)}
        >
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>
              Pay / Settle Due ({settleTarget?.invoice_number})
            </Text>
            {settleTarget && (
              <>
                <View
                  style={{
                    backgroundColor: '#F5E1DE',
                    borderRadius: 12,
                    padding: 12,
                    marginBottom: 12,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: THEME.tomato }}>
                    Remaining Due
                  </Text>
                  <Text
                    style={{
                      fontSize: 18,
                      fontWeight: '800',
                      color: THEME.tomato,
                      fontVariant: ['tabular-nums'],
                    }}
                  >
                    {formatRupees(settleTarget.due_amount_paise)}
                  </Text>
                </View>

                <View
                  style={{
                    backgroundColor: THEME.softAmberTint,
                    borderRadius: 12,
                    padding: 12,
                    marginBottom: 12,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <View>
                    <Text style={{ fontSize: 10.5, fontWeight: '800', color: THEME.amberActiveIcon }}>
                      STORE UPI ID
                    </Text>
                    <Text style={{ fontSize: 13.5, fontWeight: '800', color: THEME.charcoal, marginTop: 2 }}>
                      bulkgrocery.b2b@okicici
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={handleCopyUpi}
                    style={{
                      backgroundColor: '#FFFFFF',
                      paddingHorizontal: 12,
                      paddingVertical: 6,
                      borderRadius: 99,
                      borderWidth: 1,
                      borderColor: THEME.border,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '800', color: THEME.charcoal }}>Copy</Text>
                  </TouchableOpacity>
                </View>

                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <TouchableOpacity
                    style={[
                      styles.billFilterPill,
                      { flex: 1, alignItems: 'center' },
                      settleMethod === 'UPI' && styles.billFilterPillActive,
                    ]}
                    onPress={() => setSettleMethod('UPI')}
                  >
                    <Text
                      style={[
                        styles.billFilterText,
                        settleMethod === 'UPI' && styles.billFilterTextActive,
                      ]}
                    >
                      UPI Transfer
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[
                      styles.billFilterPill,
                      { flex: 1, alignItems: 'center' },
                      settleMethod === 'CASH_PICKUP' && styles.billFilterPillActive,
                    ]}
                    onPress={() => setSettleMethod('CASH_PICKUP')}
                  >
                    <Text
                      style={[
                        styles.billFilterText,
                        settleMethod === 'CASH_PICKUP' && styles.billFilterTextActive,
                      ]}
                    >
                      Request Cash Pickup
                    </Text>
                  </TouchableOpacity>
                </View>

                <TextInput
                  style={styles.input}
                  placeholder={
                    settleMethod === 'UPI'
                      ? 'Enter UTR / UPI Reference Note...'
                      : 'Preferred pickup time / note (optional)...'
                  }
                  placeholderTextColor="#6B7280"
                  value={settleRefNote}
                  onChangeText={setSettleRefNote}
                />

                <Text style={{ fontSize: 11, color: THEME.mutedText, marginTop: 8 }}>
                  Branch staff will verify and record your payment onto the ledger.
                </Text>

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
                  <TouchableOpacity
                    style={[styles.primaryTrackBtn, { flex: 1, paddingVertical: 12 }]}
                    disabled={submittingSettle}
                    onPress={() => void submitSettlementRequest()}
                  >
                    <Text style={styles.primaryTrackBtnText}>
                      {submittingSettle ? 'Sending...' : 'Submit for Verification'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.modalCancel} onPress={() => setSettleTarget(null)}>
                    <Text style={{ color: THEME.charcoal, fontWeight: '700' }}>Close</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </TouchableOpacity>
      </Modal>

      {/* OVERFLOW ACTION SHEET */}
      <Modal
        visible={menuBooking !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setMenuBooking(null)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setMenuBooking(null)}
        >
          <View style={styles.modalCard} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>Order Actions ({menuBooking?.bookingNumber})</Text>
            {menuBooking && (
              <View style={{ gap: 8 }}>
                <TouchableOpacity
                  style={styles.menuSheetBtn}
                  onPress={() => {
                    const target = menuBooking;
                    setMenuBooking(null);
                    openBill(target.id);
                  }}
                >
                  <Ionicons name="document-text-outline" size={18} color={THEME.amberActiveIcon} />
                  <Text style={styles.menuSheetText}>View Bill / Download PDF</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.menuSheetBtn}
                  onPress={() => {
                    const target = menuBooking;
                    setMenuBooking(null);
                    onReorder(target);
                  }}
                >
                  <Ionicons name="repeat-outline" size={18} color={THEME.charcoal} />
                  <Text style={styles.menuSheetText}>Reorder Items</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.menuSheetBtn}
                  onPress={() => {
                    const target = menuBooking;
                    setMenuBooking(null);
                    loadComplaints();
                    setComplaintTarget(target);
                  }}
                >
                  <Ionicons name="chatbubble-ellipses-outline" size={18} color={THEME.deepSage} />
                  <Text style={styles.menuSheetText}>
                    {(() => {
                      const cnt = complaints.filter((c) => c.bookingId === menuBooking.id).length;
                      return cnt > 0 ? `Support (${cnt})` : 'Report Issue';
                    })()}
                  </Text>
                </TouchableOpacity>

                {['PENDING', 'ACCEPTED', 'PREPARING'].includes(menuBooking.status) && (
                  <TouchableOpacity
                    style={styles.menuSheetBtn}
                    onPress={() => {
                      const target = menuBooking;
                      setMenuBooking(null);
                      setCancelTarget(target);
                    }}
                  >
                    <Ionicons name="close-circle-outline" size={18} color={THEME.redText} />
                    <Text style={[styles.menuSheetText, { color: THEME.redText }]}>
                      Request Cancel
                    </Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.menuSheetBtn}
                  onPress={() => {
                    const target = menuBooking;
                    setMenuBooking(null);
                    setDetailBooking(target);
                  }}
                >
                  <Ionicons name="information-circle-outline" size={18} color={THEME.charcoal} />
                  <Text style={styles.menuSheetText}>Info & Timeline</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.ivoryBg },
  header: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: '800', color: THEME.forest },
  sub: { fontSize: 12, color: THEME.mutedText, marginTop: 2 },
  list: { padding: 16, paddingBottom: 100 },
  card: { backgroundColor: THEME.cardBg, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: THEME.border },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  bookingNum: { fontSize: 15, fontWeight: '800', color: THEME.charcoal },
  locName: { fontSize: 12, color: THEME.sage, fontWeight: '600', marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: THEME.sageLight },
  badgeText: { fontSize: 11, fontWeight: '800', color: THEME.forest },
  dateText: { fontSize: 11, color: THEME.mutedText, marginTop: 4 },
  dispatchBox: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: THEME.sageSoft, padding: 8, borderRadius: 8, marginTop: 8 },
  dispatchText: { fontSize: 11, fontWeight: '700', color: THEME.forest, flex: 1 },
  itemsBox: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: THEME.surfaceMuted, gap: 6 },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  itemName: { flex: 1, fontSize: 12, color: THEME.charcoal },
  itemPrice: { fontSize: 12, fontWeight: '700', color: THEME.charcoal },
  rejectBox: { backgroundColor: THEME.redBg, padding: 10, borderRadius: 10, marginTop: 10 },
  rejectLabel: { fontSize: 12, fontWeight: '700', color: THEME.redText },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: THEME.surfaceMuted },
  totalLabel: { fontSize: 12, fontWeight: '600', color: THEME.mutedText },
  totalVal: { fontSize: 16, fontWeight: '800', color: THEME.forest },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  actionBtn: { backgroundColor: THEME.ivoryBg, borderWidth: 1, borderColor: THEME.border, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  actionText: { fontSize: 11, fontWeight: '700', color: THEME.forest },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: THEME.charcoal, marginTop: 10 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 },
  modalCard: { backgroundColor: THEME.cardBg, borderRadius: 16, padding: 18 },
  modalTitle: { fontSize: 16, fontWeight: '800', color: THEME.charcoal, marginBottom: 10 },
  input: { backgroundColor: THEME.ivoryBg, borderWidth: 1, borderColor: THEME.border, borderRadius: 10, padding: 10, fontSize: 14, color: '#1F2929' },
  modalBtn: { flex: 1, backgroundColor: THEME.forest, padding: 12, borderRadius: 10, alignItems: 'center' },
  modalBtnText: { color: '#FFFFFF', fontWeight: '700' },
  modalCancel: { padding: 12, borderRadius: 10, borderWidth: 1, borderColor: THEME.border, alignItems: 'center' },
  catPill: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: THEME.border },
  catPillActive: { backgroundColor: THEME.forest, borderColor: THEME.forest },
  catPillText: { fontSize: 11, fontWeight: '700', color: THEME.charcoal },
  billNotice: { backgroundColor: THEME.honeyLight, borderWidth: 1, borderColor: THEME.honeyBorder, borderRadius: 10, padding: 8, marginBottom: 10 },
  billNoticeText: { fontSize: 11, color: THEME.honeyText, fontWeight: '600' },
  billSection: { paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: THEME.surfaceMuted },
  billLabel: { fontSize: 10, fontWeight: '800', color: THEME.sageDeep, textTransform: 'uppercase', marginBottom: 2 },
  billVal: { fontSize: 13, fontWeight: '700', color: THEME.charcoal },
  billSub: { fontSize: 11.5, color: THEME.mutedText, marginTop: 1 },
  billLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', paddingVertical: 4, gap: 8 },
  billTotals: { backgroundColor: THEME.ivoryBg, borderRadius: 12, padding: 10, marginTop: 10, borderWidth: 1, borderColor: THEME.border },
  pdfBtn: { flex: 1.4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: THEME.pear, borderRadius: 12, paddingVertical: 13 },
  pdfBtnText: { color: THEME.pearText, fontWeight: '800', fontSize: 14 },
  shareBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: THEME.sageSoft, borderWidth: 1, borderColor: THEME.sageLight, borderRadius: 12, paddingVertical: 13 },
  shareBtnText: { color: THEME.sageDeep, fontWeight: '800', fontSize: 14 },
  segmentTrack: {
    flexDirection: 'row',
    backgroundColor: THEME.trackBg,
    borderRadius: 99,
    padding: 4,
    marginHorizontal: 16,
    marginTop: 6,
    marginBottom: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: 99, alignItems: 'center' },
  segmentBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#1E1B16',
    shadowOpacity: 0.06,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  segmentText: { fontSize: 11.5, fontWeight: '700', color: THEME.mutedText },
  segmentTextActive: { color: THEME.charcoal, fontWeight: '800' },
  statusStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  statusStripText: { fontSize: 12, fontWeight: '800' },
  primaryTrackBtn: {
    backgroundColor: THEME.pear,
    borderRadius: 99,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryTrackBtnText: { color: THEME.pearText, fontWeight: '800', fontSize: 13 },
  outlineDetailsBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 99,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  outlineDetailsBtnText: { color: THEME.charcoal, fontWeight: '800', fontSize: 13 },
  overflowBtn: {
    width: 42,
    height: 40,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuSheetBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: THEME.bg,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  menuSheetText: { fontSize: 13.5, fontWeight: '700', color: THEME.charcoal },
  billFilterRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 4,
  },
  billFilterPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: THEME.trackBg,
  },
  billFilterPillActive: {
    backgroundColor: THEME.pear,
  },
  billFilterText: { fontSize: 11.5, fontWeight: '700', color: THEME.mutedText },
  billFilterTextActive: { color: THEME.pearText, fontWeight: '800' },
  billSummaryGrid: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.border,
    gap: 4,
  },
  billSummaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontVariant: ['tabular-nums'],
  },
  billSummaryLabel: { fontSize: 12, color: THEME.mutedText },
  billSummaryVal: { fontSize: 12.5, fontWeight: '700', color: THEME.charcoal, fontVariant: ['tabular-nums'] },
  installmentBox: {
    marginTop: 8,
    backgroundColor: THEME.bg,
    borderRadius: 10,
    padding: 10,
    gap: 6,
  },
  installmentRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    fontVariant: ['tabular-nums'],
  },
});
