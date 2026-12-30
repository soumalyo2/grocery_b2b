import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  ImageBackground,
  LayoutAnimation,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProductCard } from '../../components/ProductCard';
import { ProductDetailSheet } from '../../components/sheets/ProductDetailSheet';
import { LAYOUT, THEME } from '../theme';
import type { Category, GodownProduct, Location } from '../../types';

interface Props {
  location: Location;
  categories: Category[];
  products: GodownProduct[];
  cart: Record<string, number>;
  initialCategoryId?: string;
  loading: boolean;
  error: string | null;
  onChangeQty: (product: GodownProduct, nextQty: number) => void;
  onRefresh: () => void;
  onSwitchLocation: () => void;
  onSelectGodownById?: (godownId: string) => void;
}

const BANNER_IMG =
  'https://images.unsplash.com/photo-1515543904379-3d757afe72e4?auto=format&fit=crop&w=1000&q=80';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export function getCategoryTabMeta(name: string): {
  shortLabel: string;
  iconName: keyof typeof Ionicons.glyphMap;
} {
  const lower = name.toLowerCase();
  if (lower === 'all') return { shortLabel: 'All', iconName: 'grid' };
  if (lower.includes('pulses') || lower.includes('dal')) {
    return { shortLabel: 'Dal', iconName: 'nutrition' };
  }
  if (lower.includes('basmati') || lower.includes('kamini')) {
    return { shortLabel: 'Basmati', iconName: 'sparkles' };
  }
  if (lower.includes('miniket') || lower.includes('ratna') || lower.includes('rice')) {
    return { shortLabel: 'Rice', iconName: 'leaf' };
  }
  if (lower.includes('oil')) {
    return { shortLabel: 'Oils', iconName: 'water' };
  }
  if (lower.includes('potato') || lower.includes('atta') || lower.includes('staple')) {
    return { shortLabel: 'Staples', iconName: 'basket' };
  }
  return {
    shortLabel: name.length > 10 ? `${name.slice(0, 9).trim()}…` : name,
    iconName: 'cube-outline',
  };
}

export function CatalogueScreen({
  location,
  categories,
  products,
  cart,
  initialCategoryId,
  loading,
  error,
  onChangeQty,
  onRefresh,
  onSwitchLocation,
  onSelectGodownById,
}: Props) {
  const insets = useSafeAreaInsets();
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(initialCategoryId || 'ALL');
  const [search, setSearch] = useState('');
  const [searchExpanded, setSearchExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [detailProduct, setDetailProduct] = useState<GodownProduct | null>(null);
  const [manualRefreshing, setManualRefreshing] = useState(false);

  const bottomPad = 64 + Math.max(insets.bottom, 10) + 28;

  const handleManualRefresh = () => {
    setManualRefreshing(true);
    onRefresh();
    setTimeout(() => setManualRefreshing(false), 600);
  };

  const toggleSearch = (open: boolean) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSearchExpanded(open);
  };

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of products) {
      map.set(p.categoryId, (map.get(p.categoryId) || 0) + 1);
    }
    return map;
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategoryId !== 'ALL' && p.categoryId !== selectedCategoryId) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [products, selectedCategoryId, search]);

  return (
    <View style={styles.container}>
      <ImageBackground source={{ uri: BANNER_IMG }} style={styles.banner}>
        <View style={styles.bannerOverlay}>
          <View style={styles.headerRow}>
            <TouchableOpacity style={styles.hubPill} onPress={onSwitchLocation}>
              <Ionicons name="location" size={14} color={THEME.pearText} />
              <Text style={styles.hubText}>{location.name} · {location.code}</Text>
              <Ionicons name="chevron-down" size={14} color={THEME.pearText} />
            </TouchableOpacity>

            <View style={styles.rightControls}>
              <Text style={styles.countText}>{filtered.length} SKUs</Text>
              <TouchableOpacity
                style={[styles.iconBtn, search.trim().length > 0 && !searchExpanded && styles.iconBtnActive]}
                onPress={() => toggleSearch(!searchExpanded)}
                accessibilityLabel="Search catalog"
              >
                <Ionicons name="search" size={18} color="#FAF7F2" />
                {search.trim().length > 0 && !searchExpanded && <View style={styles.searchDot} />}
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.iconBtn}
                onPress={() => setViewMode((m) => (m === 'grid' ? 'list' : 'grid'))}
                accessibilityLabel="Toggle grid or list view"
              >
                <Ionicons
                  name={viewMode === 'grid' ? 'list' : 'grid'}
                  size={18}
                  color="#FAF7F2"
                />
              </TouchableOpacity>
            </View>
          </View>

          {searchExpanded && (
            <View style={styles.searchRow}>
              <View style={styles.searchWrap}>
                <Ionicons name="search" size={17} color={THEME.mutedText} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="Search SKU, rice, dal, oil, maida..."
                  placeholderTextColor={THEME.mutedText}
                  value={search}
                  onChangeText={setSearch}
                  autoFocus
                  returnKeyType="search"
                />
                {search.length > 0 && (
                  <TouchableOpacity
                    onPress={() => setSearch('')}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Ionicons name="close-circle" size={18} color={THEME.mutedText} />
                  </TouchableOpacity>
                )}
              </View>
              <TouchableOpacity
                style={styles.cancelSearchBtn}
                onPress={() => toggleSearch(false)}
              >
                <Text style={styles.cancelSearchText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          )}

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.catScroll}
            contentContainerStyle={styles.catContent}
          >
            {[
              { id: 'ALL', name: 'ALL', count: products.length },
              ...categories.map((c) => ({
                id: c.id,
                name: c.name,
                count: categoryCounts.get(c.id) || 0,
              })),
            ].map((tab) => {
              const active = selectedCategoryId === tab.id;
              const meta = getCategoryTabMeta(tab.name);
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={styles.catTab}
                  onPress={() => setSelectedCategoryId(tab.id)}
                  activeOpacity={0.8}
                >
                  <Ionicons
                    name={meta.iconName}
                    size={22}
                    color={active ? THEME.pear : 'rgba(255, 255, 255, 0.72)'}
                  />
                  <Text
                    style={[styles.catLabel, active && styles.catLabelActive]}
                    numberOfLines={1}
                  >
                    {meta.shortLabel}
                  </Text>
                  <Text style={[styles.catCount, active && styles.catCountActive]}>
                    {tab.count}
                  </Text>
                  <View style={[styles.catUnderline, active && styles.catUnderlineActive]} />
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </ImageBackground>

      {loading && products.length === 0 ? (
        <ActivityIndicator size="large" color={THEME.pear} style={{ marginTop: 40 }} />
      ) : error ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={onRefresh}>
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          key={viewMode}
          data={filtered}
          numColumns={viewMode === 'grid' ? 2 : 1}
          columnWrapperStyle={viewMode === 'grid' ? styles.gridRow : undefined}
          keyExtractor={(item) => item.godownProductId}
          contentContainerStyle={[styles.listContent, { paddingBottom: bottomPad }]}
          refreshing={manualRefreshing}
          onRefresh={handleManualRefresh}
          renderItem={({ item }) => (
            <ProductCard
              product={item}
              qty={cart[item.godownProductId] || 0}
              viewMode={viewMode}
              onChangeQty={onChangeQty}
              onPressDetail={setDetailProduct}
            />
          )}
        />
      )}

      <ProductDetailSheet
        product={detailProduct}
        location={location}
        currentCartQty={detailProduct ? cart[detailProduct.godownProductId] || 0 : 0}
        onClose={() => setDetailProduct(null)}
        onApplyQty={onChangeQty}
        onSwitchGodown={onSelectGodownById}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.bg },
  banner: { backgroundColor: THEME.storefrontDark },
  bannerOverlay: {
    backgroundColor: 'rgba(28, 25, 20, 0.84)',
    paddingTop: 10,
    paddingBottom: 0,
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  hubPill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.pear,
    paddingHorizontal: 12,
    borderRadius: 99,
    flexShrink: 1,
  },
  hubText: { color: THEME.pearText, fontWeight: '800', fontSize: 12 },
  rightControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  countText: { color: THEME.honey, fontSize: 12, fontWeight: '700', marginRight: 2 },
  iconBtn: {
    width: LAYOUT.minTouch - 4,
    height: LAYOUT.minTouch - 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnActive: {
    borderColor: THEME.pear,
    backgroundColor: 'rgba(232, 155, 45, 0.22)',
  },
  searchDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 99,
    backgroundColor: THEME.pear,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  searchWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  searchInput: { flex: 1, fontSize: 14, color: THEME.charcoal, paddingVertical: 2 },
  cancelSearchBtn: {
    paddingHorizontal: 8,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  cancelSearchText: {
    color: THEME.honey,
    fontSize: 13,
    fontWeight: '700',
  },
  catScroll: {
    marginTop: 2,
    flexGrow: 0,
  },
  catContent: {
    paddingHorizontal: 14,
    gap: 4,
    alignItems: 'flex-end',
  },
  catTab: {
    minWidth: 72,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  catLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: 'rgba(255, 255, 255, 0.72)',
  },
  catLabelActive: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
  catCount: {
    fontSize: 10,
    fontWeight: '600',
    color: 'rgba(244, 211, 161, 0.65)',
    marginBottom: 4,
  },
  catCountActive: {
    color: THEME.pear,
    fontWeight: '800',
  },
  catUnderline: {
    height: 3,
    width: '100%',
    borderRadius: 99,
    backgroundColor: 'transparent',
  },
  catUnderlineActive: {
    backgroundColor: THEME.pear,
  },
  listContent: { padding: 14, paddingBottom: 160 },
  gridRow: { gap: 10 },
  centerBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  errorText: { color: THEME.tomato, marginBottom: 12, textAlign: 'center', fontWeight: '600' },
  retryBtn: { backgroundColor: THEME.pear, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 10 },
  retryText: { color: THEME.pearText, fontWeight: '800' },
});
