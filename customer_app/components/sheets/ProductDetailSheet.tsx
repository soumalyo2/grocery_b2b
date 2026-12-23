import React, { useEffect, useState } from 'react';
import { Alert, Linking, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ProductVisual } from '../ProductVisual';
import { LAYOUT, THEME, formatBaseQty, formatRupees, formatSalesAndBase } from '../../src/theme';
import type { GodownProduct, Location } from '../../types';

interface Props {
  product: GodownProduct | null;
  location: Location;
  currentCartQty: number;
  onClose: () => void;
  onApplyQty: (product: GodownProduct, nextQty: number) => void;
  onSwitchGodown?: (godownId: string) => void;
}

export function ProductDetailSheet({
  product,
  location,
  currentCartQty,
  onClose,
  onApplyQty,
  onSwitchGodown,
}: Props) {
  const [draftQty, setDraftQty] = useState(1);

  useEffect(() => {
    if (product) {
      setDraftQty(currentCartQty > 0 ? currentCartQty : Math.min(product.minOrderQty, Math.max(1, product.availableSalesQty)));
    }
  }, [product, currentCartQty]);

  if (!product) return null;

  const outOfStock = product.availableSalesQty <= 0;
  const presets = [
    { label: `MOQ (${product.minOrderQty})`, value: product.minOrderQty },
    { label: '+5', delta: 5 },
    { label: '+10', delta: 10 },
    { label: '+25', delta: 25 },
  ];

  const clampQty = (val: number) =>
    Math.min(Math.max(product.minOrderQty, Math.trunc(val)), Math.max(product.minOrderQty, product.availableSalesQty));

  return (
    <Modal visible={product !== null} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollBody}>
            <View style={styles.mediaWrap}>
              <ProductVisual imageKey={product.imageKey} height={180} borderRadius={16} />
              <TouchableOpacity style={styles.closeIcon} onPress={onClose}>
                <Ionicons name="close" size={20} color={THEME.charcoal} />
              </TouchableOpacity>
            </View>

            <Text style={styles.sku}>
              {product.sku} • {product.categoryName}
            </Text>
            <Text style={styles.name}>{product.name}</Text>
            <Text style={styles.desc}>{product.description}</Text>

            <View style={styles.specRow}>
              <View style={styles.honeySpecCard}>
                <Text style={styles.specLabel}>MOQ</Text>
                <Text style={styles.specVal}>
                  {product.minOrderQty} {product.salesUnit}
                </Text>
              </View>
              <View style={styles.honeySpecCard}>
                <Text style={styles.specLabel}>Stock ({location.code})</Text>
                <Text style={styles.specVal}>
                  {product.availableSalesQty} {product.salesUnit}s
                </Text>
              </View>
              <View style={styles.honeySpecCard}>
                <Text style={styles.specLabel}>Unit Price</Text>
                <Text style={styles.specVal}>{formatRupees(product.ratePaise)}</Text>
                <Text style={styles.specSub}>
                  {formatRupees(product.ratePerBaseUnitPaise)}/{product.baseUnit}
                </Text>
              </View>
            </View>

            {outOfStock && (product.otherGodownsStock?.length ?? 0) > 0 && (
              <View
                style={{
                  backgroundColor: THEME.softAmberAlt,
                  borderColor: THEME.pear,
                  borderWidth: 1,
                  borderRadius: 16,
                  padding: 14,
                  marginTop: 14,
                  gap: 10,
                }}
              >
                <Text style={{ fontSize: 13.5, fontWeight: '800', color: THEME.charcoal }}>
                  Out of stock at {location.name} — Available elsewhere
                </Text>
                {product.otherGodownsStock!.map((hub) => (
                  <View
                    key={hub.godownId}
                    style={{
                      backgroundColor: '#FFFFFF',
                      borderRadius: 12,
                      padding: 10,
                      borderWidth: 1,
                      borderColor: THEME.border,
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text style={{ fontSize: 13, fontWeight: '800', color: THEME.charcoal }}>
                        {hub.name} ({hub.code})
                      </Text>
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: THEME.deepSage }}>
                        In stock · {hub.availableQty} {product.salesUnit}s
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      {onSwitchGodown && (
                        <TouchableOpacity
                          style={{
                            flex: 1,
                            backgroundColor: THEME.pear,
                            borderRadius: 99,
                            paddingVertical: 8,
                            alignItems: 'center',
                          }}
                          onPress={() => {
                            onSwitchGodown(hub.godownId);
                            onClose();
                          }}
                        >
                          <Text style={{ fontSize: 12, fontWeight: '800', color: THEME.pearText }}>
                            Switch Hub
                          </Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        style={{
                          flex: 1,
                          backgroundColor: THEME.softSageTint,
                          borderRadius: 99,
                          paddingVertical: 8,
                          alignItems: 'center',
                        }}
                        onPress={async () => {
                          const telUrl = `tel:${hub.phone}`;
                          const canOpen = await Linking.canOpenURL(telUrl).catch(() => false);
                          if (canOpen) {
                            await Linking.openURL(telUrl);
                          } else {
                            Alert.alert(
                              `Contact ${hub.name} Staff`,
                              `Call ${hub.phone} to request transfer of ${product.name} (${product.sku}) from ${hub.code} to ${location.code}.`
                            );
                          }
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '800', color: THEME.deepSage }}>
                          Contact Staff
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            )}

            {!outOfStock && (
              <>
                <Text style={styles.presetTitle}>Quick Quantity Presets</Text>
                <View style={styles.presetRow}>
                  {presets.map((p) => (
                    <TouchableOpacity
                      key={p.label}
                      style={styles.presetChip}
                      onPress={() =>
                        setDraftQty((prev) =>
                          clampQty(p.value !== undefined ? p.value : prev + (p.delta || 0))
                        )
                      }
                    >
                      <Text style={styles.presetText}>{p.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={styles.liveSummary}>
                  <View>
                    <Text style={styles.liveLabel}>Selected Volume</Text>
                    <Text style={styles.liveVol}>
                      {formatSalesAndBase(
                        draftQty,
                        product.salesUnit,
                        product.conversionFactorMillis,
                        product.baseUnit
                      )}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.liveLabel}>Subtotal</Text>
                    <Text style={styles.liveTotal}>
                      {formatRupees(product.ratePaise * draftQty)}
                    </Text>
                  </View>
                </View>
              </>
            )}
          </ScrollView>

          <View style={styles.footer}>
            {outOfStock ? (
              <View style={styles.outBtn}>
                <Text style={styles.outBtnText}>Currently Out of Stock at {location.name}</Text>
              </View>
            ) : (
              <View style={styles.footerRow}>
                <View style={styles.stepper}>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => setDraftQty((q) => clampQty(q - 1))}
                  >
                    <Ionicons name="remove" size={18} color={THEME.charcoal} />
                  </TouchableOpacity>
                  <Text style={styles.stepQty}>{draftQty}</Text>
                  <TouchableOpacity
                    style={styles.stepBtn}
                    onPress={() => setDraftQty((q) => clampQty(q + 1))}
                  >
                    <Ionicons name="add" size={18} color={THEME.charcoal} />
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.ctaBtn}
                  onPress={() => {
                    onApplyQty(product, draftQty);
                    onClose();
                  }}
                >
                  <Ionicons name="bag-add" size={18} color={THEME.pearText} />
                  <Text style={styles.ctaText}>
                    Add to Cart · {formatRupees(product.ratePaise * draftQty)}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(18, 17, 14, 0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: THEME.cardBg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
    paddingTop: 10,
  },
  handle: {
    width: 44,
    height: 4,
    borderRadius: 99,
    backgroundColor: THEME.border,
    alignSelf: 'center',
    marginBottom: 10,
  },
  scrollBody: { paddingHorizontal: 18, paddingBottom: 18 },
  mediaWrap: { position: 'relative', marginBottom: 14 },
  closeIcon: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 36,
    height: 36,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sku: { fontSize: 11, fontWeight: '800', color: THEME.sageDeep, letterSpacing: 0.4 },
  name: { fontSize: 20, fontWeight: '800', color: THEME.charcoal, marginTop: 4 },
  desc: { fontSize: 13, color: THEME.mutedText, lineHeight: 19, marginTop: 6 },
  specRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  honeySpecCard: {
    flex: 1,
    backgroundColor: THEME.honeyLight,
    borderWidth: 1,
    borderColor: THEME.honeyBorder,
    borderRadius: 12,
    padding: 10,
  },
  specLabel: { fontSize: 10, fontWeight: '700', color: THEME.honeyText, textTransform: 'uppercase' },
  specVal: { fontSize: 14, fontWeight: '800', color: THEME.charcoal, marginTop: 3 },
  specSub: { fontSize: 10, color: THEME.mutedText, marginTop: 2 },
  presetTitle: { fontSize: 12, fontWeight: '800', color: THEME.charcoal, marginTop: 16, marginBottom: 8 },
  presetRow: { flexDirection: 'row', gap: 8 },
  presetChip: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: { fontSize: 12, fontWeight: '700', color: THEME.charcoal },
  liveSummary: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: THEME.sageSoft,
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  liveLabel: { fontSize: 11, color: THEME.sageDeep, fontWeight: '700' },
  liveVol: { fontSize: 14, fontWeight: '800', color: THEME.charcoal, marginTop: 2 },
  liveTotal: { fontSize: 18, fontWeight: '800', color: THEME.charcoal, marginTop: 2 },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: THEME.border,
    backgroundColor: THEME.cardBg,
  },
  footerRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  stepper: {
    minHeight: LAYOUT.minTouch + 4,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.surfaceMuted,
    borderRadius: 12,
    paddingHorizontal: 6,
    gap: 8,
  },
  stepBtn: { width: 34, height: 34, borderRadius: 8, backgroundColor: THEME.cardBg, alignItems: 'center', justifyContent: 'center' },
  stepQty: { fontSize: 15, fontWeight: '800', color: THEME.charcoal, minWidth: 24, textAlign: 'center' },
  ctaBtn: {
    flex: 1,
    minHeight: LAYOUT.minTouch + 4,
    backgroundColor: THEME.pear,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  ctaText: { color: THEME.pearText, fontWeight: '800', fontSize: 14 },
  outBtn: { minHeight: 48, backgroundColor: THEME.tomatoSoft, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  outBtnText: { color: THEME.tomato, fontWeight: '700', fontSize: 13 },
});
