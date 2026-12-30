import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ProductVisual } from './ProductVisual';
import { LAYOUT, THEME, formatBaseQty, formatRupees } from '../src/theme';
import type { GodownProduct } from '../types';

interface Props {
  product: GodownProduct;
  qty: number;
  viewMode?: 'grid' | 'list';
  onChangeQty: (product: GodownProduct, nextQty: number) => void;
  onPressDetail: (product: GodownProduct) => void;
}

export function ProductCard({
  product,
  qty,
  viewMode = 'grid',
  onChangeQty,
  onPressDetail,
}: Props) {
  const [inputText, setInputText] = useState(qty > 0 ? String(qty) : '');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setInputText(qty > 0 ? String(qty) : '');
    setErrorMsg(null);
  }, [qty]);

  const isLoose = Boolean(product.isLoose);
  const minLooseQty = Number(((product.minQtyMilli ?? 250) / 1000).toFixed(3));
  const effectiveMin = isLoose ? minLooseQty : product.minOrderQty;
  const outOfStock = product.availableSalesQty <= 0;

  const applyQty = (nextQty: number) => {
    const clean = isLoose ? Number(nextQty.toFixed(3)) : Math.trunc(nextQty);
    if (clean <= 0) {
      setErrorMsg(null);
      onChangeQty(product, 0);
      return;
    }
    if (clean < effectiveMin) {
      setErrorMsg(`MOQ: ${effectiveMin} ${product.salesUnit}`);
      onChangeQty(product, effectiveMin);
      return;
    }
    if (clean > product.availableSalesQty) {
      setErrorMsg(`Max avail: ${product.availableSalesQty}`);
      onChangeQty(product, product.availableSalesQty);
      return;
    }
    setErrorMsg(null);
    onChangeQty(product, clean);
  };

  const handleManualEnd = () => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      applyQty(0);
      return;
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < 0 || (!isLoose && !Number.isInteger(num))) {
      setErrorMsg(isLoose ? 'Enter valid decimal qty' : 'Whole numbers only');
      setInputText(qty > 0 ? String(qty) : '');
      return;
    }
    applyQty(num);
  };

  const isGrid = viewMode === 'grid';

  return (
    <View style={[styles.card, isGrid ? styles.cardGrid : styles.cardList, outOfStock && styles.cardDisabled]}>
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => onPressDetail(product)}
        style={isGrid ? undefined : styles.listTopRow}
      >
        <View style={isGrid ? styles.mediaWrap : styles.mediaWrapList}>
          <ProductVisual
            imageKey={product.imageKey}
            height={isGrid ? 106 : 84}
            width={isGrid ? '100%' : 88}
            borderRadius={12}
          />
          <View style={styles.skuOverlay}>
            <Text style={styles.skuTag}>{product.sku}</Text>
          </View>
          <View
            style={[
              styles.stockBadgeOverlay,
              outOfStock ? styles.stockOut : product.isLowStock ? styles.stockLow : styles.stockOk,
            ]}
          >
            <Text
              style={[
                styles.stockText,
                outOfStock ? styles.stockOutText : product.isLowStock ? styles.stockLowText : styles.stockOkText,
              ]}
            >
              {outOfStock ? 'Out' : product.isLowStock ? 'Low' : 'Avail'}
            </Text>
          </View>
        </View>

        <View style={isGrid ? styles.bodyGrid : styles.bodyList}>
          <Text style={styles.name} numberOfLines={2}>
            {product.name}
          </Text>
          <Text style={styles.packMeta} numberOfLines={1}>
            {formatBaseQty(product.conversionFactorMillis, product.baseUnit)} {product.salesUnit}
          </Text>

          <View style={styles.specsRow}>
            <View style={styles.moqChip}>
              <Text style={styles.moqText}>
                {isLoose ? `Loose · Min ${effectiveMin} ${product.salesUnit}` : `MOQ: ${product.minOrderQty}`}
              </Text>
            </View>
            <Text style={styles.availText} numberOfLines={1}>
              {isLoose ? `${Number(product.availableSalesQty).toFixed(1)} ${product.salesUnit} left` : `${product.availableSalesQty} ${product.salesUnit}s`}
            </Text>
          </View>

          <View style={styles.priceRow}>
            <Text style={styles.price}>
              {formatRupees(product.ratePaise)}
              <Text style={styles.unit}>/{product.salesUnit}</Text>
            </Text>
            {qty > 0 && (
              <Text style={styles.linePreview}>{formatRupees(Math.round(product.ratePaise * qty))}</Text>
            )}
          </View>
        </View>
      </TouchableOpacity>

      <View style={styles.actionFooter}>
        {outOfStock ? (
          (product.otherGodownsStock?.length ?? 0) > 0 ? (
            <TouchableOpacity
              style={{
                backgroundColor: THEME.softAmberTint,
                borderWidth: 1,
                borderColor: THEME.pear,
                borderRadius: 99,
                paddingVertical: 8,
                paddingHorizontal: 10,
                alignItems: 'center',
              }}
              onPress={() => onPressDetail(product)}
              activeOpacity={0.85}
            >
              <Text style={{ fontSize: 11, fontWeight: '800', color: THEME.amberActiveIcon }}>
                Out here · At {product.otherGodownsStock!.length}{' '}
                {product.otherGodownsStock!.length === 1 ? 'other hub' : 'other hubs'}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.unavailBtn}>
              <Text style={styles.unavailText}>Out of Stock</Text>
            </View>
          )
        ) : qty === 0 ? (
          <TouchableOpacity
            style={styles.pearAddBtn}
            onPress={() =>
              isLoose
                ? onPressDetail(product)
                : applyQty(Math.min(product.minOrderQty, product.availableSalesQty))
            }
            activeOpacity={0.85}
          >
            <Ionicons name="bag-add" size={16} color={THEME.pearText} />
            <Text style={styles.pearAddText}>
              {isLoose ? 'Select Qty' : `Add ${product.minOrderQty} +`}
            </Text>
          </TouchableOpacity>
        ) : (
          <View style={styles.stepper}>
            <TouchableOpacity style={styles.stepBtn} onPress={() => applyQty(qty - (isLoose ? 0.5 : 1))}>
              <Ionicons name="remove" size={16} color={THEME.charcoal} />
            </TouchableOpacity>
            <TextInput
              style={styles.qtyInput}
              value={inputText}
              onChangeText={setInputText}
              onEndEditing={handleManualEnd}
              onSubmitEditing={handleManualEnd}
              keyboardType={isLoose ? 'decimal-pad' : 'number-pad'}
              selectTextOnFocus
            />
            <TouchableOpacity style={styles.stepBtn} onPress={() => applyQty(qty + (isLoose ? 0.5 : 1))}>
              <Ionicons name="add" size={16} color={THEME.charcoal} />
            </TouchableOpacity>
          </View>
        )}
      </View>

      {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.cardBg,
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    shadowColor: '#1F1A12',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  cardGrid: {
    flex: 1,
    marginBottom: 12,
    justifyContent: 'space-between',
  },
  cardList: {
    marginBottom: 12,
    padding: 12,
  },
  cardDisabled: { opacity: 0.7 },
  listTopRow: { flexDirection: 'row', gap: 12 },
  mediaWrap: { position: 'relative', marginBottom: 8 },
  mediaWrapList: { position: 'relative', width: 88 },
  skuOverlay: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(28, 25, 20, 0.78)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  skuTag: { color: '#FAF7F2', fontSize: 9, fontWeight: '800', letterSpacing: 0.3 },
  stockBadgeOverlay: {
    position: 'absolute',
    top: 6,
    right: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 99,
  },
  stockOk: { backgroundColor: '#EDF2E8' },
  stockLow: { backgroundColor: '#FDF0DB' },
  stockOut: { backgroundColor: '#FCE9E6' },
  stockText: { fontSize: 9, fontWeight: '800' },
  stockOkText: { color: THEME.sageDeep },
  stockLowText: { color: THEME.honeyText },
  stockOutText: { color: THEME.tomato },
  bodyGrid: { gap: 4 },
  bodyList: { flex: 1, gap: 4 },
  name: { fontSize: 13.5, fontWeight: '700', color: THEME.charcoal, lineHeight: 18, minHeight: 36 },
  packMeta: { fontSize: 11, color: THEME.mutedText, fontWeight: '600' },
  specsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  moqChip: {
    backgroundColor: THEME.honeyLight,
    borderWidth: 1,
    borderColor: THEME.honeyBorder,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  moqText: { fontSize: 10, fontWeight: '700', color: THEME.honeyText },
  availText: { fontSize: 10, fontWeight: '700', color: THEME.sageDeep },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 4 },
  price: { fontSize: 15, fontWeight: '800', color: THEME.charcoal, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 11, fontWeight: '500', color: THEME.mutedText },
  linePreview: { fontSize: 11, fontWeight: '800', color: THEME.sageDeep },
  actionFooter: { marginTop: 10 },
  pearAddBtn: {
    minHeight: LAYOUT.minTouch,
    backgroundColor: THEME.pear,
    borderRadius: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  pearAddText: { color: THEME.pearText, fontWeight: '800', fontSize: 13 },
  unavailBtn: {
    minHeight: LAYOUT.minTouch,
    backgroundColor: THEME.tomatoSoft,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unavailText: { color: THEME.tomato, fontWeight: '700', fontSize: 12 },
  stepper: {
    minHeight: LAYOUT.minTouch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.honeyLight,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: THEME.honeyBorder,
    paddingHorizontal: 4,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: THEME.cardBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyInput: {
    minWidth: 38,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '800',
    color: THEME.charcoal,
  },
  errorText: { color: THEME.tomato, fontSize: 10, fontWeight: '700', marginTop: 4 },
});
