import React, { useEffect, useState } from 'react';
import { Alert, Linking, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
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
  const [looseSubUnit, setLooseSubUnit] = useState<'base' | 'sub'>('base');
  const [looseInput, setLooseInput] = useState('1');

  const isLoose = Boolean(product?.isLoose);
  const minLooseQty = Number(((product?.minQtyMilli ?? 250) / 1000).toFixed(3));
  const effectiveMin = isLoose ? minLooseQty : (product?.minOrderQty ?? 1);

  useEffect(() => {
    if (product) {
      const initial = currentCartQty > 0 ? currentCartQty : Math.min(effectiveMin, Math.max(effectiveMin, product.availableSalesQty));
      setDraftQty(initial);
      setLooseSubUnit('base');
      setLooseInput(String(initial));
    }
  }, [product, currentCartQty, effectiveMin]);

  if (!product) return null;

  const outOfStock = product.availableSalesQty <= 0;
  const subUnitName = product.baseUnit === 'L' ? 'ml' : 'g';
  const presets = isLoose
    ? (product.baseUnit === 'L'
        ? [
            { label: '250ml', value: 0.25 },
            { label: '500ml', value: 0.5 },
            { label: '1L', value: 1 },
            { label: '2L', value: 2 },
            { label: '5L', value: 5 },
          ]
        : [
            { label: '250g', value: 0.25 },
            { label: '500g', value: 0.5 },
            { label: '1kg', value: 1 },
            { label: '2kg', value: 2 },
            { label: '5kg', value: 5 },
          ])
    : [
        { label: `MOQ (${product.minOrderQty})`, value: product.minOrderQty },
        { label: '+5', delta: 5 },
        { label: '+10', delta: 10 },
        { label: '+25', delta: 25 },
      ];

  const clampQty = (val: number) => {
    const clean = isLoose ? Number(val.toFixed(3)) : Math.trunc(val);
    return Math.min(Math.max(effectiveMin, clean), Math.max(effectiveMin, product.availableSalesQty));
  };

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
                <Text style={styles.presetTitle}>
                  {isLoose ? `Select Loose Quantity (${product.baseUnit} / ${subUnitName})` : 'Quick Quantity Presets'}
                </Text>
                {isLoose && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                    <View style={{ flexDirection: 'row', borderRadius: 10, borderWidth: 1, borderColor: THEME.border, overflow: 'hidden' }}>
                      <TouchableOpacity
                        style={{ paddingHorizontal: 12, paddingVertical: 7, backgroundColor: looseSubUnit === 'base' ? THEME.forest : THEME.cardBg }}
                        onPress={() => {
                          setLooseSubUnit('base');
                          setLooseInput(String(draftQty));
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: looseSubUnit === 'base' ? '#FFFFFF' : THEME.charcoal }}>
                          {product.baseUnit}
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={{ paddingHorizontal: 12, paddingVertical: 7, backgroundColor: looseSubUnit === 'sub' ? THEME.forest : THEME.cardBg }}
                        onPress={() => {
                          setLooseSubUnit('sub');
                          setLooseInput(String(Math.round(draftQty * 1000)));
                        }}
                      >
                        <Text style={{ fontSize: 12, fontWeight: '700', color: looseSubUnit === 'sub' ? '#FFFFFF' : THEME.charcoal }}>
                          {subUnitName}
                        </Text>
                      </TouchableOpacity>
                    </View>
                    <TextInput
                      style={{
                        flex: 1,
                        borderWidth: 1,
                        borderColor: THEME.border,
                        borderRadius: 10,
                        paddingHorizontal: 12,
                        paddingVertical: 7,
                        fontSize: 14,
                        fontWeight: '700',
                        color: THEME.charcoal,
                        backgroundColor: THEME.cardBg,
                      }}
                      keyboardType="decimal-pad"
                      value={looseInput}
                      onChangeText={(txt) => {
                        setLooseInput(txt);
                        const num = Number.parseFloat(txt);
                        if (Number.isFinite(num) && num > 0) {
                          const baseVal = looseSubUnit === 'sub' ? num / 1000 : num;
                          setDraftQty(clampQty(baseVal));
                        }
                      }}
                      placeholder={`Enter ${looseSubUnit === 'sub' ? subUnitName : product.baseUnit}`}
                    />
                  </View>
                )}
                <View style={styles.presetRow}>
                  {presets.map((p: any) => (
                    <TouchableOpacity
                      key={p.label}
                      style={styles.presetChip}
                      onPress={() => {
                        const next = clampQty(p.value !== undefined ? p.value : draftQty + (p.delta || 0));
                        setDraftQty(next);
                        setLooseInput(looseSubUnit === 'sub' ? String(Math.round(next * 1000)) : String(next));
                      }}
                    >
                      <Text style={styles.presetText}>{p.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={styles.liveSummary}>
                  <View>
                    <Text style={styles.liveLabel}>Selected Volume</Text>
                    <Text style={styles.liveVol}>
                      {isLoose
                        ? `${draftQty.toFixed(3)} ${product.baseUnit}`
                        : formatSalesAndBase(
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
                      {formatRupees(Math.round(product.ratePaise * draftQty))}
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
                    onPress={() => {
                      const next = clampQty(draftQty - (isLoose ? 0.5 : 1));
                      setDraftQty(next);
                      setLooseInput(looseSubUnit === 'sub' ? String(Math.round(next * 1000)) : String(next));
                    }}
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
