import React, { useEffect, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { PHOTO_FALLBACKS, ProductVisual } from '../../components/ProductVisual';
import { THEME, formatRupees } from '../theme';
import { useLanguage } from '../i18n/LanguageContext';
import type {
  Booking,
  BookingStatus,
  Category,
  CustomerAddress,
  GodownProduct,
  Location,
  User,
} from '../../types';

interface Props {
  user: User;
  location: Location;
  address: CustomerAddress | null;
  locations: Location[];
  addresses: CustomerAddress[];
  categories: Category[];
  products: GodownProduct[];
  bookings: Booking[];
  unreadCount: number;
  onOpenCatalog: (categoryId?: string) => void;
  onOpenOrders: (tab?: 'active' | 'past' | 'invoices') => void;
  onSelectLocation: (loc: Location, address?: CustomerAddress | null) => void;
  onOpenHub: () => void;
  onOpenNotifications: () => void;
  onReorder: (booking: Booking) => void;
  onQuickAdd: (product: GodownProduct) => void;
}

const PROGRESS_STEPS: BookingStatus[] = [
  'PENDING',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

function getProgressIndex(status: BookingStatus): number {
  if (status === 'DELIVERED') return 4;
  if (status === 'OUT_FOR_DELIVERY' || status === 'VEHICLE_ASSIGNED') return 3;
  if (status === 'PREPARING' || status === 'PACKED') return 2;
  if (status === 'ACCEPTED') return 1;
  return 0;
}

function formatFriendlyStatus(status: BookingStatus): string {
  return status
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function getCategoryIcon(slug: string): keyof typeof Ionicons.glyphMap {
  const s = slug.toLowerCase();
  if (s.includes('pulse') || s.includes('dal')) return 'leaf-outline';
  if (s.includes('basmati')) return 'sparkles-outline';
  if (s.includes('rice')) return 'nutrition-outline';
  if (s.includes('oil')) return 'water-outline';
  if (s.includes('staple') || s.includes('potato') || s.includes('atta')) return 'basket-outline';
  return 'cube-outline';
}

function getCategoryPhoto(slug: string): string {
  const s = slug.toLowerCase();
  if (s.includes('pulse') || s.includes('dal')) return PHOTO_FALLBACKS.pulses;
  if (s.includes('basmati')) return PHOTO_FALLBACKS.rice_basmati;
  if (s.includes('rice')) return PHOTO_FALLBACKS.rice_miniket;
  if (s.includes('oil')) return PHOTO_FALLBACKS.oil;
  return PHOTO_FALLBACKS.staples;
}

export function HomeScreen({
  user,
  location,
  address,
  locations,
  addresses,
  categories,
  products,
  bookings,
  onOpenCatalog,
  onOpenOrders,
  onSelectLocation,
  onOpenHub,
  onReorder,
  onQuickAdd,
}: Props) {
  const [searchText, setSearchText] = useState('');
  const [isHubDropdownOpen, setIsHubDropdownOpen] = useState(false);
  const [hubToast, setHubToast] = useState<string | null>(null);

  useEffect(() => {
    if (!hubToast) return;
    const t = setTimeout(() => setHubToast(null), 2600);
    return () => clearTimeout(t);
  }, [hubToast]);

  const latest = bookings[0];
  const recommended = products.filter((p) => p.availableSalesQty > 0).slice(0, 8);
  const ownerDisplay = user.ownerName || user.name || 'Partner';
  const duePaise = user?.currentDuePaise ?? 0;

  const { t } = useLanguage();
  const hour = new Date().getHours();
  const greetingText =
    hour < 12
      ? t('home.goodMorning', { name: ownerDisplay })
      : hour < 17
      ? t('home.goodAfternoon', { name: ownerDisplay })
      : t('home.goodEvening', { name: ownerDisplay });
  const activeIdx = latest ? getProgressIndex(latest.status) : 0;

  const handlePickHub = (loc: Location, addr?: CustomerAddress | null) => {
    setIsHubDropdownOpen(false);
    onSelectLocation(loc, addr);
    setHubToast(`Switched to ${loc.name} (${loc.code})`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: THEME.bg }}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* AMBER HERO STOREFRONT CARD + EMBEDDED FLOATING SEARCH BAR */}
        <View style={styles.heroWrap}>
          <View style={styles.heroCard}>
            <View style={styles.heroOvalAccent} />
            <View style={styles.heroOvalAccentInner} />

            <View style={styles.heroTopRow}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text style={styles.shopEyebrow} maxFontSizeMultiplier={1.2}>
                  {t('home.wholesaleStorefront').toUpperCase()}
                </Text>
                <Text style={styles.greetingText} numberOfLines={1}>
                  {greetingText}
                </Text>
                <Text style={styles.shopName} numberOfLines={1} maxFontSizeMultiplier={1.2}>
                  {user.shopName || user.name}
                </Text>
              </View>

              {/* Conditional Due Pill right-aligned directly above Switch */}
              {duePaise > 0 && (
                <TouchableOpacity
                  style={styles.heroDuePill}
                  onPress={() => onOpenOrders('invoices')}
                  activeOpacity={0.85}
                >
                  <Text
                    style={styles.heroDuePillText}
                    maxFontSizeMultiplier={1.2}
                    numberOfLines={1}
                  >
                    Due {formatRupees(duePaise)}
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.heroBottomRow}>
              <TouchableOpacity
                style={styles.locationChip}
                onPress={() => setIsHubDropdownOpen((o) => !o)}
                activeOpacity={0.85}
              >
                <Ionicons name="location" size={14} color={THEME.amberActiveIcon} />
                <Text
                  style={styles.locationChipText}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.2}
                >
                  {location.name}
                  {address ? ` · ${address.pincode}` : ''}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.switchPill}
                onPress={() => setIsHubDropdownOpen((o) => !o)}
                activeOpacity={0.85}
              >
                <Ionicons name="swap-horizontal" size={13} color="#FFFFFF" />
                <Text
                  style={styles.switchText}
                  maxFontSizeMultiplier={1.2}
                  numberOfLines={1}
                >
                  {t('home.switchHub')} {isHubDropdownOpen ? '▴' : '▾'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Embedded Floating Search Bar */}
          <View style={styles.floatingSearchBar}>
            <Ionicons name="search" size={18} color={THEME.mutedText} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search rice, dal, oil..."
              placeholderTextColor={THEME.mutedText}
              value={searchText}
              onChangeText={setSearchText}
              returnKeyType="search"
              numberOfLines={1}
              maxFontSizeMultiplier={1.2}
              onSubmitEditing={() => onOpenCatalog(undefined)}
            />
            <TouchableOpacity
              style={styles.micCircleBtn}
              onPress={() => onOpenCatalog(undefined)}
              accessibilityLabel="Search catalog"
            >
              <Ionicons name="mic-outline" size={17} color={THEME.amberActiveIcon} />
            </TouchableOpacity>
          </View>
        </View>

        {hubToast && (
          <View style={styles.hubToast}>
            <Ionicons name="checkmark-circle" size={15} color={THEME.deepSage} />
            <Text style={styles.hubToastText}>{hubToast}</Text>
          </View>
        )}

        {/* LATEST ORDER CARD WITH 5-SEGMENT PROGRESS BAR */}
        {latest && (
          <View style={styles.activeCard}>
            <View style={styles.activeHeader}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text style={styles.latestLabel}>Latest order</Text>
                <Text style={styles.activeTitle} numberOfLines={1}>
                  {latest.bookingNumber}
                </Text>
              </View>
              <View
                style={[
                  styles.statusPill,
                  {
                    backgroundColor:
                      latest.status === 'DELIVERED' ? THEME.softSageTint : THEME.softAmberTint,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusPillText,
                    {
                      color: latest.status === 'DELIVERED' ? THEME.deepSage : THEME.amberActiveIcon,
                    },
                  ]}
                  maxFontSizeMultiplier={1.2}
                  numberOfLines={1}
                >
                  {formatFriendlyStatus(latest.status)}
                </Text>
              </View>
            </View>

            <View style={styles.progressRow}>
              {PROGRESS_STEPS.map((step, idx) => {
                let segColor = THEME.progressEmpty;
                if (idx < activeIdx || latest.status === 'DELIVERED') {
                  segColor = THEME.deepSage;
                } else if (idx === activeIdx) {
                  segColor = THEME.pear;
                }
                return <View key={step} style={[styles.progressSeg, { backgroundColor: segColor }]} />;
              })}
            </View>

            <View style={styles.latestFooter}>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text style={styles.activeMeta}>
                  {latest.items.length} {latest.items.length === 1 ? 'item' : 'items'} ·{' '}
                  <Text style={{ fontWeight: '800', color: THEME.charcoal }}>
                    {formatRupees(latest.grandTotalPaise)}
                  </Text>
                </Text>
                <Text style={styles.activeSubMeta} numberOfLines={1}>
                  {latest.locationName}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <TouchableOpacity style={styles.reorderLinkBtn} onPress={() => onReorder(latest)}>
                  <Text style={styles.reorderLinkText} maxFontSizeMultiplier={1.2}>
                    Reorder All
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.trackBtn} onPress={() => onOpenOrders('active')}>
                  <Text style={styles.trackBtnText} maxFontSizeMultiplier={1.2}>
                    Track
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {/* BROWSE CATEGORIES — 3-COLUMN GRID WITH SUBTLE BLENDED PHOTOS */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeading}>{t('home.browseCategories')}</Text>
          <TouchableOpacity onPress={() => onOpenCatalog(undefined)}>
            <Text style={styles.seeAll}>{t('home.seeAll')}</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.catGrid3Col}>
          {categories.slice(0, 6).map((c, idx) => {
            const isAmberTile = idx % 2 === 0;
            const count = products.filter((p) => p.categoryId === c.id).length;
            const overlayBg = isAmberTile
              ? 'rgba(30, 24, 16, 0.54)'
              : 'rgba(24, 36, 28, 0.56)';
            return (
              <TouchableOpacity
                key={c.id}
                style={styles.catTile}
                onPress={() => onOpenCatalog(c.id)}
                activeOpacity={0.85}
              >
                <Image
                  source={{ uri: getCategoryPhoto(c.slug) }}
                  style={styles.catBgPhoto}
                  resizeMode="cover"
                />
                <View style={[styles.catTintOverlay, { backgroundColor: overlayBg }]}>
                  <View style={styles.catIconCircle}>
                    <Ionicons
                      name={getCategoryIcon(c.slug)}
                      size={18}
                      color={isAmberTile ? THEME.amberActiveIcon : THEME.deepSage}
                    />
                  </View>
                  <View>
                    <Text style={styles.catTileName} numberOfLines={2}>
                      {c.name}
                    </Text>
                    <Text style={styles.catTileCount}>{count} items</Text>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* BUY AGAIN & RECOMMENDED */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionHeading}>Buy again & recommended</Text>
          <TouchableOpacity onPress={() => onOpenCatalog(undefined)}>
            <Text style={styles.seeAll}>See all</Text>
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.recRow}
        >
          {recommended.map((item) => (
            <View key={item.godownProductId} style={styles.recCard}>
              <TouchableOpacity activeOpacity={0.85} onPress={() => onOpenCatalog(item.categoryId)}>
                <ProductVisual imageKey={item.imageKey} height={86} borderRadius={12} />
                <Text style={styles.recName} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={styles.recUnit}>
                  {item.conversionFactorMillis / 1000} {item.baseUnit} {item.salesUnit}
                </Text>
              </TouchableOpacity>
              <View style={styles.recBottom}>
                <Text style={styles.recPrice}>{formatRupees(item.ratePaise)}</Text>
                <TouchableOpacity
                  style={styles.circleAddBtn}
                  onPress={() => onQuickAdd(item)}
                  accessibilityLabel={`Quick add ${item.name}`}
                >
                  <Ionicons name="bag-add" size={16} color={THEME.pearText} />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </ScrollView>

        {/* TODAY'S GODOWN RATES */}
        <Text style={[styles.sectionHeading, { marginTop: 18, marginBottom: 10 }]}>
          Today's Godown Rates ({location.code})
        </Text>
        <View style={styles.ratesCard}>
          {products.slice(0, 6).map((p, idx) => (
            <TouchableOpacity
              key={p.godownProductId}
              style={[styles.rateRow, idx > 0 && styles.rateDivider]}
              onPress={() => onOpenCatalog(p.categoryId)}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.rateName}>{p.name}</Text>
                <Text style={styles.rateSub}>
                  {p.salesUnit} ({p.conversionFactorMillis / 1000} {p.baseUnit})
                </Text>
              </View>
              <Text style={styles.ratePrice}>{formatRupees(p.ratePaise)}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>

      {/* IN-PLACE HUB & SAVED ADDRESS DROPDOWN POPOVER */}
      <Modal
        visible={isHubDropdownOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setIsHubDropdownOpen(false)}
      >
        <Pressable
          style={styles.dropdownBackdrop}
          onPress={() => setIsHubDropdownOpen(false)}
        >
          <Pressable style={styles.dropdownCard} onPress={() => {}}>
            <View style={styles.dropdownHeader}>
              <Text style={styles.dropdownTitle}>Switch Fulfillment Godown</Text>
              <TouchableOpacity onPress={() => setIsHubDropdownOpen(false)}>
                <Ionicons name="close" size={18} color={THEME.mutedText} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 300 }}>
              {locations.map((loc) => {
                const isActive = loc.id === location.id;
                return (
                  <TouchableOpacity
                    key={loc.id}
                    style={[styles.dropdownRow, isActive && styles.dropdownRowActive]}
                    onPress={() => handlePickHub(loc, address?.resolvedLocationId === loc.id ? address : null)}
                  >
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.dropdownHubName}>{loc.name}</Text>
                        <View style={styles.dropdownCodePill}>
                          <Text style={styles.dropdownCodeText}>{loc.code}</Text>
                        </View>
                      </View>
                      <Text style={styles.dropdownAddr} numberOfLines={1}>
                        {loc.address}
                      </Text>
                    </View>
                    {isActive && (
                      <Ionicons name="checkmark-circle" size={20} color={THEME.deepSage} />
                    )}
                  </TouchableOpacity>
                );
              })}

              {addresses.length > 0 && (
                <>
                  <Text style={styles.dropdownSubSection}>Saved Delivery Addresses</Text>
                  {addresses.map((addr) => {
                    const matchedLoc = locations.find((l) => l.id === addr.resolvedLocationId);
                    if (!matchedLoc) return null;
                    const isActive = address?.id === addr.id && location.id === matchedLoc.id;
                    return (
                      <TouchableOpacity
                        key={addr.id}
                        style={[styles.dropdownRow, isActive && styles.dropdownRowActive]}
                        onPress={() => handlePickHub(matchedLoc, addr)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.dropdownHubName}>
                            {addr.label} ({addr.pincode})
                          </Text>
                          <Text style={styles.dropdownAddr} numberOfLines={1}>
                            {addr.addressLine} · {matchedLoc.name}
                          </Text>
                        </View>
                        {isActive && (
                          <Ionicons name="checkmark-circle" size={20} color={THEME.deepSage} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </>
              )}
            </ScrollView>

            <View style={styles.dropdownDivider} />
            <TouchableOpacity
              style={styles.dropdownFooterBtn}
              onPress={() => {
                setIsHubDropdownOpen(false);
                onOpenHub();
              }}
            >
              <Ionicons name="add-circle-outline" size={18} color={THEME.amberActiveIcon} />
              <Text style={styles.dropdownFooterText}>Add delivery address / pincode</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.bg },
  content: { padding: 16, paddingBottom: 160 },
  heroWrap: { marginBottom: 34, position: 'relative' },
  heroCard: {
    backgroundColor: THEME.pear,
    borderRadius: 22,
    padding: 18,
    paddingBottom: 38,
    overflow: 'hidden',
    position: 'relative',
  },
  heroOvalAccent: {
    position: 'absolute',
    right: -32,
    top: -28,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  heroOvalAccentInner: {
    position: 'absolute',
    right: 18,
    bottom: -36,
    width: 105,
    height: 105,
    borderRadius: 55,
    backgroundColor: 'rgba(243, 184, 91, 0.55)',
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  shopEyebrow: {
    color: 'rgba(30, 27, 22, 0.72)',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  greetingText: { color: '#1E1B16', fontSize: 12.5, fontWeight: '600', marginTop: 4 },
  shopName: { color: '#1E1B16', fontSize: 22, fontWeight: '800', marginTop: 2 },
  heroDuePill: {
    flexShrink: 0,
    backgroundColor: '#FDF0D5',
    borderWidth: 1,
    borderColor: '#C64632',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    alignSelf: 'flex-start',
  },
  heroDuePillText: {
    color: '#C64632',
    fontSize: 11.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  heroBottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
  },
  locationChip: {
    flex: 1,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 99,
  },
  locationChipText: { flex: 1, flexShrink: 1, fontSize: 12, fontWeight: '700', color: '#1E1B16' },
  switchPill: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#1E1B16',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
  },
  switchText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  floatingSearchBar: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: -22,
    backgroundColor: '#FFFFFF',
    borderRadius: 99,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    shadowColor: '#1E1B16',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  searchInput: { flex: 1, fontSize: 13, color: '#1E1B16', paddingVertical: 4 },
  micCircleBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: THEME.softAmberTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hubToast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.softSageTint,
    borderWidth: 1,
    borderColor: THEME.sageLight,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  hubToastText: { fontSize: 12, fontWeight: '700', color: THEME.deepSage },
  activeCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.border,
    marginBottom: 18,
  },
  activeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  latestLabel: { fontSize: 11, fontWeight: '600', color: THEME.mutedText },
  activeTitle: { fontSize: 15, fontWeight: '800', color: THEME.charcoal, marginTop: 1 },
  statusPill: { flexShrink: 0, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99 },
  statusPillText: { fontSize: 11, fontWeight: '800' },
  progressRow: { flexDirection: 'row', gap: 5, marginVertical: 12 },
  progressSeg: { flex: 1, height: 6, borderRadius: 99 },
  latestFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
  },
  activeMeta: { fontSize: 12.5, color: THEME.mutedText },
  activeSubMeta: { fontSize: 11, color: THEME.mutedText, marginTop: 2 },
  reorderLinkBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.bg,
  },
  reorderLinkText: { fontSize: 11.5, fontWeight: '700', color: THEME.charcoal },
  trackBtn: {
    backgroundColor: THEME.pear,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 99,
  },
  trackBtnText: { fontSize: 12, fontWeight: '800', color: THEME.pearText },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionHeading: { fontSize: 16, fontWeight: '800', color: THEME.charcoal },
  seeAll: { fontSize: 13, fontWeight: '700', color: THEME.amberActiveIcon },
  catGrid3Col: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  catTile: {
    width: '31.2%',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: THEME.border,
    minHeight: 112,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: '#1C1914',
  },
  catBgPhoto: {
    ...StyleSheet.absoluteFillObject,
    opacity: 1,
  },
  catTintOverlay: {
    flex: 1,
    padding: 11,
    justifyContent: 'space-between',
  },
  catIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  catTileName: { fontSize: 11.5, fontWeight: '800', color: '#FFFFFF', lineHeight: 15 },
  catTileCount: { fontSize: 10.5, fontWeight: '700', color: THEME.honey, marginTop: 4 },
  recRow: { gap: 12, paddingRight: 16 },
  recCard: {
    width: 158,
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 10,
    borderWidth: 1,
    borderColor: THEME.border,
    justifyContent: 'space-between',
  },
  recName: { fontSize: 13, fontWeight: '700', color: THEME.charcoal, marginTop: 8, minHeight: 34 },
  recUnit: { fontSize: 11, color: THEME.mutedText, marginTop: 2 },
  recBottom: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
  },
  recPrice: { fontSize: 15, fontWeight: '800', color: THEME.charcoal },
  circleAddBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.pear,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratesCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: THEME.border,
    paddingHorizontal: 14,
  },
  rateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 10,
  },
  rateDivider: { borderTopWidth: 1, borderTopColor: THEME.border },
  rateName: { fontSize: 13.5, fontWeight: '700', color: THEME.charcoal },
  rateSub: { fontSize: 11.5, color: THEME.mutedText, marginTop: 2 },
  ratePrice: { fontSize: 14, fontWeight: '800', color: THEME.charcoal },
  dropdownBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 27, 22, 0.35)',
    justifyContent: 'center',
    padding: 18,
  },
  dropdownCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: THEME.border,
    padding: 14,
    shadowColor: '#1E1B16',
    shadowOpacity: 0.14,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 8,
  },
  dropdownHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  dropdownTitle: { fontSize: 15, fontWeight: '800', color: THEME.charcoal },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 11,
    borderRadius: 14,
    marginBottom: 6,
    backgroundColor: THEME.bg,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dropdownRowActive: {
    backgroundColor: THEME.softSageTint,
    borderColor: THEME.sageLight,
  },
  dropdownHubName: { fontSize: 13.5, fontWeight: '800', color: THEME.charcoal },
  dropdownCodePill: {
    backgroundColor: THEME.softAmberTint,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 99,
  },
  dropdownCodeText: { fontSize: 10, fontWeight: '800', color: THEME.amberActiveIcon },
  dropdownAddr: { fontSize: 11.5, color: THEME.mutedText, marginTop: 2 },
  dropdownSubSection: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.mutedText,
    textTransform: 'uppercase',
    marginTop: 8,
    marginBottom: 6,
    marginLeft: 4,
  },
  dropdownDivider: { height: 1, backgroundColor: THEME.border, marginVertical: 8 },
  dropdownFooterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  dropdownFooterText: { fontSize: 13, fontWeight: '800', color: THEME.amberActiveIcon },
});
