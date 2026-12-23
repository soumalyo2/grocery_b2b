import React from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LAYOUT, THEME, formatRupees, formatSalesAndBase } from '../../src/theme';
import type { Booking, BookingStatus } from '../../types';

interface Props {
  booking: Booking | null;
  onClose: () => void;
  onViewBill?: (booking: Booking) => void;
  onReorder?: (booking: Booking) => void;
}

export function formatBookingStatusLabel(status: BookingStatus | string): string {
  switch (status) {
    case 'PENDING':
      return 'Pending Approval';
    case 'ACCEPTED':
      return 'Accepted by Hub';
    case 'PREPARING':
      return 'Preparing';
    case 'PACKED':
      return 'Packed';
    case 'VEHICLE_ASSIGNED':
      return 'Vehicle Assigned';
    case 'OUT_FOR_DELIVERY':
      return 'Out for Delivery';
    case 'DELIVERED':
      return 'Delivered';
    case 'CANCELLATION_REQUESTED':
      return 'Cancellation Requested';
    case 'CANCELLED':
      return 'Cancelled';
    case 'REJECTED':
      return 'Rejected';
    default:
      return String(status)
        .toLowerCase()
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
  }
}

export function getStatusPillColors(status: BookingStatus | string): { bg: string; fg: string } {
  if (status === 'REJECTED' || status === 'CANCELLED') {
    return { bg: THEME.tomatoSoft, fg: THEME.tomato };
  }
  if (status === 'PENDING' || status === 'CANCELLATION_REQUESTED') {
    return { bg: THEME.honeyLight, fg: THEME.honeyText };
  }
  return { bg: THEME.sageSoft, fg: THEME.sageDeep };
}

type StepState = 'done' | 'active' | 'upcoming' | 'danger';

interface TimelineStep {
  key: string;
  label: string;
  state: StepState;
  timestamp?: string;
}

function buildTimeline(booking: Booking): TimelineStep[] {
  const historyMap = new Map<string, string>();
  for (const h of booking.history || []) {
    historyMap.set(h.toStatus, h.createdAt);
  }

  if (booking.status === 'REJECTED' || booking.status === 'CANCELLED' || booking.status === 'CANCELLATION_REQUESTED') {
    const isTerminalDanger = booking.status === 'REJECTED' || booking.status === 'CANCELLED';
    return [
      {
        key: 'PENDING',
        label: 'Order Placed',
        state: 'done',
        timestamp: booking.createdAt,
      },
      {
        key: booking.status,
        label: formatBookingStatusLabel(booking.status),
        state: isTerminalDanger ? 'danger' : 'active',
        timestamp: historyMap.get(booking.status),
      },
    ];
  }

  const orderRank: Record<string, number> = {
    PENDING: 0,
    ACCEPTED: 1,
    PREPARING: 2,
    PACKED: 2,
    VEHICLE_ASSIGNED: 3,
    OUT_FOR_DELIVERY: 3,
    DELIVERED: 4,
  };
  const rank = orderRank[booking.status] ?? 0;

  const steps: { key: string; label: string; minRank: number; histKeys: string[] }[] = [
    { key: 'PLACED', label: 'Order Placed', minRank: 0, histKeys: ['PENDING'] },
    { key: 'ACCEPTED', label: 'Accepted by Hub', minRank: 1, histKeys: ['ACCEPTED'] },
    { key: 'PREP', label: 'Preparing / Packed', minRank: 2, histKeys: ['PACKED', 'PREPARING'] },
    { key: 'DELIVERY', label: 'Out for Delivery', minRank: 3, histKeys: ['OUT_FOR_DELIVERY', 'VEHICLE_ASSIGNED'] },
    { key: 'DELIVERED', label: 'Delivered', minRank: 4, histKeys: ['DELIVERED'] },
  ];

  return steps.map((s) => {
    let state: StepState = 'upcoming';
    if (rank > s.minRank || (s.minRank === 4 && rank === 4)) state = 'done';
    else if (rank === s.minRank) state = 'active';
    const ts = s.histKeys.map((k) => historyMap.get(k)).find(Boolean) || (s.minRank === 0 ? booking.createdAt : undefined);
    return { key: s.key, label: s.label, state, timestamp: ts };
  });
}

export function OrderDetailSheet({ booking, onClose, onViewBill, onReorder }: Props) {
  const insets = useSafeAreaInsets();
  if (!booking) return null;

  const statusColors = getStatusPillColors(booking.status);
  const timeline = buildTimeline(booking);

  return (
    <Modal visible={booking !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />

        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 20) }]}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.orderNum}>{booking.bookingNumber}</Text>
              <View style={[styles.statusPill, { backgroundColor: statusColors.bg }]}>
                <Text style={[styles.statusText, { color: statusColors.fg }]}>
                  {formatBookingStatusLabel(booking.status)}
                </Text>
              </View>
            </View>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={onClose}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              accessibilityRole="button"
              accessibilityLabel="Close order details"
            >
              <Ionicons name="close" size={20} color={THEME.charcoal} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            <View style={styles.card}>
              <Text style={styles.sectionLabel}>Delivery Status Timeline</Text>
              {timeline.map((step, idx) => {
                const isLast = idx === timeline.length - 1;
                const nodeBg =
                  step.state === 'done'
                    ? THEME.sage
                    : step.state === 'active'
                    ? THEME.pear
                    : step.state === 'danger'
                    ? THEME.tomato
                    : THEME.surfaceMuted;
                const nodeBorder =
                  step.state === 'upcoming' ? THEME.border : nodeBg;

                return (
                  <View key={step.key} style={styles.timelineRow}>
                    <View style={styles.railCol}>
                      <View
                        style={[
                          styles.nodeCircle,
                          { backgroundColor: nodeBg, borderColor: nodeBorder },
                        ]}
                      >
                        {step.state === 'done' && (
                          <Ionicons name="checkmark" size={12} color="#FFFFFF" />
                        )}
                        {step.state === 'danger' && (
                          <Ionicons name="close" size={12} color="#FFFFFF" />
                        )}
                        {step.state === 'active' && (
                          <View style={styles.activeInnerDot} />
                        )}
                      </View>
                      {!isLast && (
                        <View
                          style={[
                            styles.railLine,
                            {
                              backgroundColor:
                                step.state === 'done' ? THEME.sage : THEME.border,
                            },
                          ]}
                        />
                      )}
                    </View>

                    <View style={styles.stepContent}>
                      <Text
                        style={[
                          styles.stepLabel,
                          step.state === 'upcoming' && { color: THEME.mutedText, fontWeight: '600' },
                          step.state === 'danger' && { color: THEME.tomato },
                        ]}
                      >
                        {step.label}
                      </Text>
                      {step.timestamp && (
                        <Text style={styles.stepTime}>
                          {new Date(step.timestamp).toLocaleString('en-IN')}
                        </Text>
                      )}
                    </View>
                  </View>
                );
              })}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionLabel}>Order Summary</Text>
              <View style={styles.kvRow}>
                <Text style={styles.kvKey}>Supply Godown</Text>
                <Text style={styles.kvVal}>{booking.locationName}</Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvKey}>Order Date</Text>
                <Text style={styles.kvVal}>{new Date(booking.createdAt).toLocaleString('en-IN')}</Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvKey}>Settlement</Text>
                <Text style={styles.kvVal}>B2B Operational Booking</Text>
              </View>
              {booking.deliveryAddressSnapshot && (
                <View style={styles.kvRow}>
                  <Text style={styles.kvKey}>Delivery Address</Text>
                  <Text style={[styles.kvVal, { flex: 1, textAlign: 'right' }]} numberOfLines={2}>
                    {booking.deliveryAddressSnapshot}
                  </Text>
                </View>
              )}
              {booking.vehicleNumber && (
                <View style={styles.kvRow}>
                  <Text style={styles.kvKey}>Dispatch Vehicle</Text>
                  <Text style={styles.kvVal}>
                    {booking.vehicleNumber} • {booking.driverName || 'Driver'}
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.sectionLabel}>Items ({booking.items.length})</Text>
              {booking.items.map((line) => (
                <View key={line.id} style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{line.productNameSnapshot}</Text>
                    <Text style={styles.itemSub}>
                      {line.sku} ·{' '}
                      {formatSalesAndBase(
                        line.qty,
                        line.salesUnitSnapshot,
                        line.conversionFactorMillisSnapshot,
                        line.baseUnitSnapshot
                      )}
                    </Text>
                  </View>
                  <Text style={styles.itemTotal}>{formatRupees(line.lineTotalPaise)}</Text>
                </View>
              ))}

              <View style={styles.totalsDivider} />
              <View style={styles.kvRow}>
                <Text style={styles.kvKey}>Subtotal</Text>
                <Text style={styles.kvVal}>{formatRupees(booking.subtotalPaise)}</Text>
              </View>
              <View style={styles.kvRow}>
                <Text style={styles.kvKey}>Delivery Fee</Text>
                <Text style={styles.kvVal}>{formatRupees(booking.deliveryChargePaise)}</Text>
              </View>
              <View style={[styles.kvRow, { marginTop: 4 }]}>
                <Text style={styles.grandLabel}>Grand Total</Text>
                <Text style={styles.grandVal}>{formatRupees(booking.grandTotalPaise)}</Text>
              </View>
            </View>
          </ScrollView>

          {(onViewBill || onReorder) && (
            <View style={styles.footerBar}>
              {onViewBill && (
                <TouchableOpacity
                  style={styles.footerBillBtn}
                  onPress={() => {
                    onClose();
                    onViewBill(booking);
                  }}
                >
                  <Ionicons name="document-text-outline" size={16} color={THEME.honeyText} />
                  <Text style={styles.footerBillText}>View Bill</Text>
                </TouchableOpacity>
              )}
              {onReorder && (
                <TouchableOpacity
                  style={styles.footerReorderBtn}
                  onPress={() => {
                    onClose();
                    onReorder(booking);
                  }}
                >
                  <Ionicons name="repeat" size={16} color={THEME.pearText} />
                  <Text style={styles.footerReorderText}>Reorder</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(28, 25, 20, 0.54)',
  },
  sheet: {
    backgroundColor: THEME.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 28 : 20,
    borderTopWidth: 1,
    borderColor: THEME.border,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 99,
    backgroundColor: THEME.border,
    alignSelf: 'center',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  orderNum: { fontSize: 18, fontWeight: '800', color: THEME.charcoal },
  statusPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99,
    marginTop: 4,
  },
  statusText: { fontSize: 11.5, fontWeight: '800' },
  closeBtn: {
    width: LAYOUT.minTouch,
    height: LAYOUT.minTouch,
    borderRadius: 99,
    backgroundColor: THEME.cardBg,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollBody: { gap: 12, paddingBottom: 16 },
  card: {
    backgroundColor: THEME.cardBg,
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.sageDeep,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  timelineRow: { flexDirection: 'row', gap: 12, minHeight: 42 },
  railCol: { alignItems: 'center', width: 22 },
  nodeCircle: {
    width: 22,
    height: 22,
    borderRadius: 99,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeInnerDot: {
    width: 8,
    height: 8,
    borderRadius: 99,
    backgroundColor: '#FFFFFF',
  },
  railLine: { width: 2, flex: 1, marginVertical: 2 },
  stepContent: { flex: 1, paddingBottom: 10 },
  stepLabel: { fontSize: 13.5, fontWeight: '700', color: THEME.charcoal },
  stepTime: { fontSize: 11, color: THEME.mutedText, marginTop: 2 },
  kvRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    gap: 10,
  },
  kvKey: { fontSize: 12, color: THEME.mutedText, fontWeight: '600' },
  kvVal: { fontSize: 12.5, color: THEME.charcoal, fontWeight: '700', fontVariant: ['tabular-nums'] },
  itemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: 6,
    gap: 10,
  },
  itemName: { fontSize: 13, fontWeight: '700', color: THEME.charcoal },
  itemSub: { fontSize: 11, color: THEME.mutedText, marginTop: 1 },
  itemTotal: { fontSize: 13, fontWeight: '700', color: THEME.charcoal, fontVariant: ['tabular-nums'] },
  totalsDivider: { height: 1, backgroundColor: THEME.surfaceMuted, marginVertical: 8 },
  grandLabel: { fontSize: 14, fontWeight: '800', color: THEME.charcoal },
  grandVal: { fontSize: 15, fontWeight: '800', color: THEME.forest, fontVariant: ['tabular-nums'] },
  footerBar: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.border,
  },
  footerBillBtn: {
    flex: 1,
    minHeight: LAYOUT.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    backgroundColor: THEME.honeyLight,
    borderWidth: 1,
    borderColor: THEME.honeyBorder,
  },
  footerBillText: { fontSize: 13.5, fontWeight: '800', color: THEME.honeyText },
  footerReorderBtn: {
    flex: 1,
    minHeight: LAYOUT.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 12,
    backgroundColor: THEME.pear,
  },
  footerReorderText: { fontSize: 13.5, fontWeight: '800', color: THEME.pearText },
});
