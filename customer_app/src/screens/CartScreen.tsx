import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME, formatRs, formatRupees, formatSalesAndBase } from '../theme';
import { customerApi } from '../../services/api';
import type { Booking, CustomerAddress, DeliveryQuote, GodownProduct, Location } from '../../types';

interface Props {
  token: string;
  location: Location;
  address: CustomerAddress | null;
  products: GodownProduct[];
  cart: Record<string, number>;
  onChangeQty: (product: GodownProduct, nextQty: number) => void;
  onClearCart: () => void;
  onBookingDone: (booking: Booking) => void;
  onBack: () => void;
}

export function CartScreen({
  token,
  location,
  address,
  products,
  cart,
  onChangeQty,
  onClearCart,
  onBookingDone,
  onBack,
}: Props) {
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const productMap = new Map(products.map((p) => [p.godownProductId, p]));
  const lines = Object.entries(cart)
    .filter(([, qty]) => qty > 0)
    .map(([gpId, qty]) => {
      const product = productMap.get(gpId);
      if (!product) return null;
      return { product, qty, lineTotalPaise: Math.round(product.ratePaise * qty) };
    })
    .filter(Boolean) as { product: GodownProduct; qty: number; lineTotalPaise: number }[];

  const cartSignature = JSON.stringify(cart);

  const fetchQuote = useCallback(() => {
    if (lines.length === 0) {
      setQuote(null);
      setQuoteError(null);
      return;
    }
    setQuoteLoading(true);
    setQuoteError(null);
    customerApi
      .getQuote(token, {
        locationId: location.id,
        pincode: address?.pincode || null,
        items: lines.map((l) => ({ godownProductId: l.product.godownProductId, qty: l.qty })),
      })
      .then((r) => setQuote(r.quote))
      .catch((err: any) => setQuoteError(err.message || 'Unable to calculate delivery quote'))
      .finally(() => setQuoteLoading(false));
  }, [token, location.id, address?.pincode, cartSignature]);

  useEffect(() => {
    fetchQuote();
  }, [fetchQuote]);

  const subtotalPaise = lines.reduce((sum, l) => sum + l.lineTotalPaise, 0);
  const finalTotalPaise = quote ? quote.grandTotalPaise : subtotalPaise;

  const handleConfirm = async () => {
    setError(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `cust_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await customerApi.createBooking(token, {
        locationId: location.id,
        addressId: address?.id || null,
        deliveryAddressSnapshot: address
          ? `${address.label}: ${address.addressLine} - ${address.pincode}`
          : null,
        deliveryPincode: address?.pincode || null,
        customerNotes: notes.trim() || null,
        idempotencyKey,
        items: lines.map((l) => ({
          godownProductId: l.product.godownProductId,
          qty: l.qty,
          expectedRatePaise: l.product.ratePaise,
          expectedConversionMillis: l.product.conversionFactorMillis,
        })),
      });
      onBookingDone(res.booking);
    } catch (err: any) {
      setError(err.message || 'Booking submission failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={22} color={THEME.charcoal} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Cart & Checkout</Text>
          <Text style={styles.sub}>Godown: {location.name}</Text>
        </View>
        {lines.length > 0 && (
          <TouchableOpacity onPress={onClearCart}>
            <Text style={styles.clearText}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>

      {lines.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="cart-outline" size={48} color={THEME.mutedText} />
          <Text style={styles.emptyTitle}>Your procurement cart is empty</Text>
          <TouchableOpacity style={styles.browseBtn} onPress={onBack}>
            <Text style={styles.browseText}>Browse Catalogue</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.list}>
            <View style={styles.itemsCard}>
              {lines.map(({ product, qty, lineTotalPaise }, idx) => (
                <View
                  key={product.godownProductId}
                  style={[styles.lineRow, idx > 0 && styles.softDivider]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.lineName}>{product.name}</Text>
                    <Text style={styles.lineMeta}>
                      {formatRupees(product.ratePaise)} / {product.salesUnit} •{' '}
                      {formatSalesAndBase(
                        qty,
                        product.salesUnit,
                        product.conversionFactorMillis,
                        product.baseUnit
                      )}
                    </Text>
                    <View style={styles.controls}>
                      <TouchableOpacity
                        style={styles.ctrlBtn}
                        onPress={() =>
                          onChangeQty(
                            product,
                            Math.max(0, Number((qty - (product.isLoose ? 0.5 : 1)).toFixed(3)))
                          )
                        }
                      >
                        <Ionicons name="remove" size={16} color={THEME.forest} />
                      </TouchableOpacity>
                      <Text style={styles.ctrlQty}>
                        {product.isLoose ? qty.toFixed(3) : qty} {product.salesUnit}
                      </Text>
                      <TouchableOpacity
                        style={styles.ctrlBtn}
                        onPress={() =>
                          onChangeQty(
                            product,
                            Math.min(
                              product.availableSalesQty,
                              Number((qty + (product.isLoose ? 0.5 : 1)).toFixed(3))
                            )
                          )
                        }
                      >
                        <Ionicons name="add" size={16} color={THEME.forest} />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <View style={styles.rightCol}>
                    <Text style={styles.lineTotal}>{formatRupees(lineTotalPaise)}</Text>
                    <TouchableOpacity onPress={() => onChangeQty(product, 0)}>
                      <Text style={styles.removeText}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>

            <View style={styles.notesCard}>
              <Text style={styles.notesLabel}>Delivery / Loading Notes (Optional)</Text>
              <TextInput
                style={styles.notesInput}
                placeholder="Add dispatch instructions for the godown..."
                placeholderTextColor="#6B7280"
                value={notes}
                onChangeText={setNotes}
              />
            </View>

            <View style={styles.honeySummary}>
              <Text style={styles.summaryHeading}>Booking Summary</Text>

              {quoteLoading && (
                <View style={styles.quoteLoadingRow}>
                  <ActivityIndicator size="small" color={THEME.honeyText} />
                  <Text style={styles.quoteLoadingText}>Calculating delivery charges...</Text>
                </View>
              )}

              {quoteError && (
                <View style={styles.quoteErrorRow}>
                  <Text style={styles.quoteErrorText}>{quoteError}</Text>
                  <TouchableOpacity onPress={fetchQuote}>
                    <Text style={styles.retryLink}>Retry</Text>
                  </TouchableOpacity>
                </View>
              )}

              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Product Subtotal ({lines.length} items)</Text>
                <Text style={styles.sumVal}>{formatRupees(quote ? quote.subtotalPaise : subtotalPaise)}</Text>
              </View>

              {quote && (
                <>
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLabel}>Total Shipping Weight</Text>
                    <Text style={styles.sumVal}>
                      {(quote.totalShippingWeightGrams / 1000).toFixed(1)} kg
                    </Text>
                  </View>
                  <View style={styles.sumRow}>
                    <Text style={styles.sumLabel}>Delivery Charge</Text>
                    <Text style={styles.sumVal}>{formatRupees(quote.deliveryChargePaise)}</Text>
                  </View>
                  <Text style={styles.ruleHint}>{quote.ruleApplied}</Text>
                </>
              )}

              <View style={styles.summaryDivider} />

              <View style={styles.finalTotalRow}>
                <Text style={styles.finalTotalLabel}>Final Total</Text>
                <Text style={styles.finalTotalVal}>{formatRupees(finalTotalPaise)}</Text>
              </View>
            </View>

            <View style={styles.lockNotice}>
              <Ionicons name="lock-closed" size={16} color={THEME.honeyText} />
              <Text style={styles.lockNoticeText}>
                Rates and unit conversions are locked at booking submission. No online payment is
                collected in this B2B workflow.
              </Text>
            </View>
          </ScrollView>

          <SafeAreaView style={styles.stickyBar}>
            <View style={styles.stickyInner}>
              <View style={styles.stickyAddressRow}>
                <Ionicons name="location" size={15} color={THEME.forest} />
                <Text style={styles.stickyAddressText} numberOfLines={2}>
                  {address
                    ? `Deliver to: ${address.label} (${address.pincode}) — ${address.addressLine}`
                    : `Godown: ${location.name} (${location.code}) — No delivery address selected`}
                </Text>
              </View>

              {error && (
                <View style={styles.errorRow}>
                  <Text style={styles.errorText}>{error}</Text>
                  <TouchableOpacity onPress={handleConfirm} disabled={submitting}>
                    <Text style={styles.retryLink}>Retry</Text>
                  </TouchableOpacity>
                </View>
              )}

              <TouchableOpacity
                style={[styles.tomatoBtn, (submitting || quoteLoading) && { opacity: 0.7 }]}
                onPress={handleConfirm}
                disabled={submitting || quoteLoading}
                activeOpacity={0.88}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.tomatoBtnText}>
                    Confirm Booking — {formatRs(finalTotalPaise)}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </SafeAreaView>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.ivoryBg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    backgroundColor: THEME.cardBg,
    borderBottomWidth: 1,
    borderBottomColor: THEME.border,
  },
  backBtn: { padding: 4 },
  title: { fontSize: 18, fontWeight: '800', color: THEME.charcoal },
  sub: { fontSize: 12, color: THEME.sage, fontWeight: '600' },
  clearText: { color: THEME.redText, fontWeight: '700', fontSize: 13 },
  list: { padding: 16, paddingBottom: 32 },
  itemsCard: {
    backgroundColor: THEME.cardBg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  lineRow: { flexDirection: 'row', paddingVertical: 14, gap: 12 },
  softDivider: { borderTopWidth: 1, borderTopColor: '#EFEAE0' },
  lineName: { fontSize: 15, fontWeight: '700', color: THEME.charcoal },
  lineMeta: { fontSize: 12, color: THEME.mutedText, marginTop: 2 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10 },
  ctrlBtn: {
    backgroundColor: THEME.sageSoft,
    padding: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.sageLight,
  },
  ctrlQty: { fontSize: 14, fontWeight: '700', color: THEME.charcoal },
  rightCol: { alignItems: 'flex-end', justifyContent: 'space-between' },
  lineTotal: { fontSize: 15, fontWeight: '800', color: THEME.forest },
  removeText: { fontSize: 12, color: THEME.redText, fontWeight: '600' },
  notesCard: {
    backgroundColor: THEME.cardBg,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 12,
    marginBottom: 12,
  },
  notesLabel: { fontSize: 12, fontWeight: '700', color: THEME.charcoal, marginBottom: 6 },
  notesInput: {
    backgroundColor: THEME.ivoryBg,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: THEME.charcoal,
  },
  honeySummary: {
    backgroundColor: THEME.honeyLight,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.honeyBorder,
    gap: 8,
    marginBottom: 12,
  },
  summaryHeading: { fontSize: 14, fontWeight: '800', color: THEME.honeyText, marginBottom: 2 },
  quoteLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  quoteLoadingText: { fontSize: 12, color: THEME.honeyText },
  quoteErrorRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  quoteErrorText: { fontSize: 12, color: THEME.redText, flex: 1 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sumLabel: { fontSize: 13, color: THEME.charcoal },
  sumVal: { fontSize: 13, fontWeight: '700', color: THEME.charcoal },
  ruleHint: { fontSize: 11, color: THEME.honeyText },
  summaryDivider: { borderTopWidth: 1, borderTopColor: THEME.honeyBorder, marginVertical: 4 },
  finalTotalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  finalTotalLabel: { fontSize: 15, fontWeight: '700', color: THEME.charcoal },
  finalTotalVal: { fontSize: 20, fontWeight: '700', color: THEME.forest },
  lockNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.surfaceMuted,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.border,
  },
  lockNoticeText: { flex: 1, fontSize: 12, color: THEME.charcoal, lineHeight: 17 },
  stickyBar: {
    backgroundColor: THEME.cardBg,
    borderTopWidth: 1,
    borderTopColor: THEME.border,
  },
  stickyInner: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 },
  stickyAddressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 10,
  },
  stickyAddressText: { flex: 1, fontSize: 12, fontWeight: '600', color: THEME.charcoal },
  errorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: THEME.redBg,
    padding: 8,
    borderRadius: 8,
    marginBottom: 10,
  },
  errorText: { color: THEME.redText, fontSize: 12, fontWeight: '600', flex: 1 },
  retryLink: { color: THEME.forest, fontSize: 12, fontWeight: '800', marginLeft: 8 },
  tomatoBtn: {
    height: 56,
    width: '100%',
    backgroundColor: THEME.tomato,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tomatoBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 16 },
  emptyBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  emptyTitle: { fontSize: 16, fontWeight: '700', color: THEME.charcoal, marginTop: 12 },
  browseBtn: {
    backgroundColor: THEME.forest,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 14,
  },
  browseText: { color: '#FFFFFF', fontWeight: '700' },
});
