import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar as RNStatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AuthScreen } from './src/screens/AuthScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { LocationScreen } from './src/screens/LocationScreen';
import { CatalogueScreen } from './src/screens/CatalogueScreen';
import { CartScreen } from './src/screens/CartScreen';
import { BookingsScreen } from './src/screens/BookingsScreen';
import { AccountScreen } from './src/screens/AccountScreen';
import { FloatingCartBar } from './components/FloatingCartBar';
import { NotificationsSheet } from './components/sheets/NotificationsSheet';
import { BrandLogo } from './src/components/BrandLogo';
import { AppPreloader } from './src/components/AppPreloader';
import { ErrorBoundary } from './src/components/ErrorBoundary';
import { NotificationToastHost, type MobileToastItem } from './src/components/NotificationToastHost';
import { cleanNotificationCopy, SeenNotificationTracker } from '../shared/utils/notificationFormat';
import { LanguageProvider, useLanguage } from './src/i18n/LanguageContext';
import { useAndroidBackNavigation } from './src/hooks/useAndroidBackNavigation';
import { THEME } from './src/theme';
import { customerApi, getApiBaseUrl, setApiBaseUrl } from './services/api';
import { getLocalItem, removeLocalItem, setLocalItem } from './services/localDb';
import type {
  Booking,
  Category,
  CustomerAddress,
  GodownProduct,
  Location,
  NotificationItem,
  User,
} from './types';

type Tab = 'home' | 'catalog' | 'orders' | 'account' | 'hub';

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <LanguageProvider>
          <AppContent />
        </LanguageProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

function AppContent() {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const bottomNavPad = Math.max(insets.bottom, 10) + 6;
  const topSafePad = Math.max(insets.top, Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const s1 = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const s2 = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const [booting, setBooting] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(null);

  const [locations, setLocations] = useState<Location[]>([]);
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<Location | null>(null);
  const [selectedAddress, setSelectedAddress] = useState<CustomerAddress | null>(null);

  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<GodownProduct[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [toastQueue, setToastQueue] = useState<MobileToastItem[]>([]);
  const notifTrackerRef = useRef(new SeenNotificationTracker(400));

  const enqueueToast = useCallback((item: Omit<MobileToastItem, 'id'> & { id?: string }) => {
    const id = item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToastQueue((prev) => [...prev.filter((t) => t.id !== id), { ...item, id }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToastQueue((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const ingestNotifications = useCallback(
    (list: NotificationItem[]) => {
      setNotifications(list);
      const fresh = notifTrackerRef.current.filterNew(list);
      if (fresh.length === 0) return;
      const toItem = (n: NotificationItem): MobileToastItem => {
        const lower = `${n.title} ${n.message}`.toLowerCase();
        const tone = lower.includes('reject') || lower.includes('cancel') || lower.includes('escalat')
          ? 'warning'
          : lower.includes('accept') || lower.includes('deliver') || lower.includes('resolv')
          ? 'success'
          : 'info';
        return {
          id: `mob-notif-${n.id}`,
          tone,
          title: cleanNotificationCopy(n.title),
          body: cleanNotificationCopy(n.message),
          onPress: () => {
            void handleMarkNotificationRead(n.id);
            setActiveTab('orders');
          },
        };
      };
      if (fresh.length > 3) {
        fresh.slice(0, 2).forEach((n) => enqueueToast(toItem(n)));
        enqueueToast({
          id: `mob-burst-${Date.now()}`,
          tone: 'info',
          title: `+${fresh.length - 2} more new notifications`,
          body: 'Tap to open notifications.',
          onPress: () => setShowNotifications(true),
        });
      } else {
        fresh.forEach((n) => enqueueToast(toItem(n)));
      }
    },
    [enqueueToast]
  );
  const [cart, setCart] = useState<Record<string, number>>({});

  const [activeTab, setActiveTab] = useState<Tab>('home');
  const [ordersInitialTab, setOrdersInitialTab] = useState<'active' | 'past' | 'invoices'>('active');
  const [ordersBillFilter, setOrdersBillFilter] = useState<'all' | 'due' | 'paid'>('all');
  const [catalogCategoryFilter, setCatalogCategoryFilter] = useState<string | undefined>(undefined);
  const [showCart, setShowCart] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [loadingCatalog, setLoadingCatalog] = useState(false);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [syncConnected, setSyncConnected] = useState(true);

  const bootstrapUser = useCallback(async (authToken: string) => {
    const [locRes, addrRes, notRes] = await Promise.all([
      customerApi.getLocations(authToken),
      customerApi.getAddresses(authToken),
      customerApi.getNotifications(authToken),
    ]);
    setLocations(locRes.locations);
    setAddresses(addrRes.addresses);
    ingestNotifications(notRes.notifications);

    const savedLocId = await getLocalItem('selected_location_id');
    const defAddr = addrRes.addresses.find((a) => a.isDefault) || addrRes.addresses[0] || null;
    setSelectedAddress(defAddr);

    const locMatch =
      locRes.locations.find((l) => l.id === (defAddr?.resolvedLocationId || savedLocId)) ||
      locRes.locations[0] ||
      null;
    if (locMatch) setSelectedLocation(locMatch);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const savedServerUrl = await getLocalItem('server_url');
        if (savedServerUrl) {
          setApiBaseUrl(savedServerUrl);
        }
        const savedToken = await getLocalItem('auth_token');
        if (savedToken) {
          const meRes = await customerApi.me(savedToken);
          setToken(savedToken);
          setUser(meRes.user);
          await bootstrapUser(savedToken);
        }
      } catch {
        await removeLocalItem('auth_token');
      } finally {
        setBooting(false);
      }
    })();
  }, [bootstrapUser]);

  const loadCatalog = useCallback(async () => {
    if (!token || !selectedLocation) return;
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const res = await customerApi.getCatalog(token, selectedLocation.id);
      setProducts(res.products);
      setCategories(res.categories);
      setSyncConnected(true);
    } catch (err: any) {
      setCatalogError(err.message || 'Unable to load catalogue');
      setSyncConnected(false);
    } finally {
      setLoadingCatalog(false);
    }
  }, [token, selectedLocation]);

  const loadBookings = useCallback(async () => {
    if (!token) return;
    setLoadingBookings(true);
    try {
      const [bRes, nRes] = await Promise.all([
        customerApi.getBookings(token),
        customerApi.getNotifications(token),
      ]);
      setBookings(bRes.bookings);
      ingestNotifications(nRes.notifications);
      setSyncConnected(true);
    } catch {
      setSyncConnected(false);
    } finally {
      setLoadingBookings(false);
    }
  }, [token]);

  useEffect(() => {
    if (token && selectedLocation) loadCatalog();
  }, [token, selectedLocation, loadCatalog]);

  useEffect(() => {
    if (token) loadBookings();
  }, [token, loadBookings]);

  useEffect(() => {
    if (!token) return;
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource(`${getApiBaseUrl()}/api/events/stream?token=${encodeURIComponent(token)}`);
      es.onopen = () => setSyncConnected(true);
      es.onerror = () => setSyncConnected(false);
      const refresh = () => {
        loadCatalog();
        loadBookings();
      };
      ['BOOKING_UPDATED', 'DELIVERY_UPDATED', 'STOCK_UPDATED', 'RATE_UPDATED', 'UNIT_UPDATED', 'PRODUCT_UPDATED', 'COMPLAINT_UPDATED', 'NOTIFICATION'].forEach((ev) =>
        es!.addEventListener(ev, refresh)
      );
      es.addEventListener('PRODUCT_CREATED', (ev: any) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload?.locationId && payload.locationId === selectedLocation?.id) {
            loadCatalog();
          }
        } catch {
          // ignore malformed SSE payloads
        }
      });
    }
    const timer = setInterval(() => {
      loadBookings();
      if (selectedLocation) loadCatalog();
    }, 10000);
    return () => {
      es?.close();
      clearInterval(timer);
    };
  }, [token, selectedLocation, loadCatalog, loadBookings]);

  const handleAuthenticated = async (newToken: string, newUser: User) => {
    setToken(newToken);
    setUser(newUser);
    await setLocalItem('auth_token', newToken);
    await bootstrapUser(newToken);
  };

  const handleLogout = async () => {
    if (token) await customerApi.logout(token).catch(() => {});
    await removeLocalItem('auth_token');
    await removeLocalItem('selected_location_id');
    notifTrackerRef.current.reset();
    setToastQueue([]);
    setToken(null);
    setUser(null);
    setSelectedLocation(null);
    setCart({});
    setBookings([]);
    setShowCart(false);
  };

  const handleSelectLocation = async (
    loc: Location,
    address?: CustomerAddress | null,
    stayOnCurrentTab = false
  ) => {
    setSelectedLocation(loc);
    if (address !== undefined) setSelectedAddress(address);
    await setLocalItem('selected_location_id', loc.id);
    if (!stayOnCurrentTab) {
      setActiveTab('catalog');
    }
  };

  const handleChangeQty = (product: GodownProduct, nextQty: number) => {
    const wasZero = (cart[product.godownProductId] || 0) <= 0;
    setCart((prev) => {
      const next = { ...prev };
      if (nextQty <= 0) {
        delete next[product.godownProductId];
      } else {
        next[product.godownProductId] = Math.min(nextQty, product.availableSalesQty, product.maxOrderQty);
      }
      return next;
    });
    if (wasZero && nextQty > 0) {
      enqueueToast({
        id: `cart-add-${product.godownProductId}`,
        tone: 'success',
        title: 'Added to cart',
        body: `${product.name} (${nextQty} ${product.salesUnit})`,
        onPress: () => setShowCart(true),
      });
    }
  };

  const handleReorder = (booking: Booking) => {
    if (selectedLocation && booking.locationId !== selectedLocation.id) {
      const targetLoc = locations.find((l) => l.id === booking.locationId);
      if (targetLoc) setSelectedLocation(targetLoc);
    }
    const nextCart: Record<string, number> = {};
    for (const item of booking.items) {
      nextCart[item.godownProductId] = item.qty;
    }
    setCart(nextCart);
    setShowCart(true);
  };

  const cartStats = useMemo(() => {
    const prodMap = new Map(products.map((p) => [p.godownProductId, p]));
    let lineCount = 0;
    let totalPaise = 0;
    let totalUnits = 0;

    for (const [gpId, qty] of Object.entries(cart)) {
      if (qty <= 0) continue;
      const p = prodMap.get(gpId);
      if (!p) continue;
      lineCount += 1;
      totalUnits += qty;
      totalPaise += p.ratePaise * qty;
    }

    return { lineCount, totalPaise, totalUnitsText: `${totalUnits} sales units` };
  }, [cart, products]);

  const handleMarkNotificationRead = async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    if (!token) return;
    try {
      await customerApi.markNotificationRead(token, id);
    } catch {
      // ignore network error; next sync reconciles
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    enqueueToast({ tone: 'success', title: 'Marked all read', body: 'All notifications are now up to date.' });
    if (!token) return;
    try {
      await customerApi.markAllNotificationsRead(token);
    } catch {
      // ignore network error; next sync reconciles
    }
  };

  const handleBookingDone = (booking: Booking) => {
    setCart({});
    setShowCart(false);
    enqueueToast({
      tone: 'success',
      title: 'Order Placed',
      body: `Booking ${booking.bookingNumber} submitted.`,
      onPress: () => setActiveTab('orders'),
    });
    setActiveTab('orders');
    loadBookings();
    loadCatalog();
    Alert.alert(
      'Booking Confirmed',
      `Booking ${booking.bookingNumber} submitted with status PENDING for ${booking.locationName}.`
    );
  };

  useAndroidBackNavigation({
    hasActiveOverlay: showCart || showNotifications,
    onCloseOverlay: () => {
      if (showNotifications) setShowNotifications(false);
      else if (showCart) setShowCart(false);
    },
    isOnCatalogWithFilter: activeTab === 'catalog' && Boolean(catalogCategoryFilter),
    onClearCatalogFilter: () => setCatalogCategoryFilter(undefined),
    isOnHomeTab: activeTab === 'home',
    onNavigateHome: () => setActiveTab('home'),
  });

  if (booting) {
    return <AppPreloader ready={false} />;
  }

  if (!token || !user) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar style="dark" />
        <AuthScreen onAuthenticated={handleAuthenticated} />
        <NotificationsSheet
        visible={showNotifications}
        notifications={notifications}
        onClose={() => setShowNotifications(false)}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onOpenOrder={() => setActiveTab('orders')}
      />
      <AppPreloader ready={!booting} />
    </SafeAreaView>
    );
  }

  if (!selectedLocation) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar style="dark" />
        <LocationScreen
          token={token}
          locations={locations}
          addresses={addresses}
          selectedLocation={null}
          selectedAddress={selectedAddress}
          cartItemCount={0}
          onSelectLocation={handleSelectLocation}
          onAddressAdded={(addr) => setAddresses((prev) => [addr, ...prev])}
        />
        <NotificationsSheet
        visible={showNotifications}
        notifications={notifications}
        onClose={() => setShowNotifications(false)}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onOpenOrder={() => setActiveTab('orders')}
      />
      <AppPreloader ready={!booting} />
    </SafeAreaView>
    );
  }

  if (showCart) {
    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar style="dark" />
        <CartScreen
          token={token}
          location={selectedLocation}
          address={selectedAddress}
          products={products}
          cart={cart}
          onChangeQty={handleChangeQty}
          onClearCart={() => setCart({})}
          onBookingDone={handleBookingDone}
          onBack={() => setShowCart(false)}
        />
        <NotificationsSheet
        visible={showNotifications}
        notifications={notifications}
        onClose={() => setShowNotifications(false)}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onOpenOrder={() => setActiveTab('orders')}
      />
      <AppPreloader ready={!booting} />
    </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.safe, { paddingTop: topSafePad }]}>
      <StatusBar style="dark" />
      <View style={styles.topStrip}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, flexShrink: 1 }}>
          <BrandLogo size={34} />
          <Text style={styles.topUser} numberOfLines={1} maxFontSizeMultiplier={1.2}>
            {user.shopName || user.name}
          </Text>
          <View style={[styles.syncPill, syncConnected ? styles.syncLive : styles.syncWarn]}>
            <View style={[styles.dot, { backgroundColor: syncConnected ? THEME.deepSage : THEME.pear }]} />
            <Text
              style={[styles.syncText, { color: syncConnected ? THEME.deepSage : THEME.honeyText }]}
              maxFontSizeMultiplier={1.2}
              numberOfLines={1}
            >
              {syncConnected ? 'Live' : 'Reconnecting'}
            </Text>
          </View>
        </View>
        <View style={styles.topRightPills}>
          <TouchableOpacity
            style={styles.bellCircleBtn}
            onPress={() => {
              loadBookings();
              setShowNotifications(true);
            }}
            accessibilityLabel="Open notifications"
          >
            <Ionicons name="notifications-outline" size={18} color={THEME.charcoal} />
            {notifications.filter((n) => !n.isRead).length > 0 && (
              <View style={styles.bellCountBadge}>
                <Text style={styles.bellCountText} maxFontSizeMultiplier={1.2}>
                  {notifications.filter((n) => !n.isRead).length}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <Text style={styles.hubCode} maxFontSizeMultiplier={1.2}>
            {selectedLocation.code}
          </Text>
        </View>
      </View>

      {!syncConnected && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={14} color="#7C4D00" />
          <Text style={styles.offlineBannerText}>
            Reconnecting to M. I. Traders server…
          </Text>
        </View>
      )}

      <View style={{ flex: 1 }}>
        {activeTab === 'home' && (
          <HomeScreen
            user={user}
            location={selectedLocation}
            address={selectedAddress}
            locations={locations}
            addresses={addresses}
            categories={categories}
            products={products}
            bookings={bookings}
            unreadCount={notifications.filter((n) => !n.isRead).length}
            onOpenCatalog={(catId) => {
              setCatalogCategoryFilter(catId);
              setActiveTab('catalog');
            }}
            onOpenOrders={(tabName = 'active') => {
              setOrdersInitialTab(tabName);
              setOrdersBillFilter(tabName === 'invoices' ? 'due' : 'all');
              setActiveTab('orders');
            }}
            onSelectLocation={(loc, addr) => handleSelectLocation(loc, addr, true)}
            onOpenHub={() => setActiveTab('hub')}
            onOpenNotifications={() => {
              loadBookings();
              setShowNotifications(true);
            }}
            onReorder={handleReorder}
            onQuickAdd={(product) => {
              const cur = cart[product.godownProductId] || 0;
              handleChangeQty(product, cur === 0 ? product.minOrderQty : cur + 1);
            }}
          />
        )}
        {activeTab === 'catalog' && (
          <CatalogueScreen
            location={selectedLocation}
            categories={categories}
            products={products}
            cart={cart}
            initialCategoryId={catalogCategoryFilter}
            loading={loadingCatalog}
            error={catalogError}
            onChangeQty={handleChangeQty}
            onRefresh={loadCatalog}
            onSwitchLocation={() => setActiveTab('hub')}
            onSelectGodownById={(godownId) => {
              const target = locations.find((l) => l.id === godownId);
              if (target) {
                handleSelectLocation(target, null, false);
              }
            }}
          />
        )}
        {activeTab === 'orders' && (
          <BookingsScreen
            token={token}
            bookings={bookings}
            loading={loadingBookings}
            initialTab={ordersInitialTab}
            initialBillFilter={ordersBillFilter}
            onRefresh={loadBookings}
            onReorder={handleReorder}
          />
        )}
        {activeTab === 'account' && (
          <AccountScreen
            token={token}
            user={user}
            location={selectedLocation}
            unreadCount={notifications.filter((n) => !n.isRead).length}
            onProfileUpdated={setUser}
            onOpenAddresses={() => setActiveTab('hub')}
            onOpenInvoices={() => {
              setOrdersInitialTab('invoices');
              setOrdersBillFilter((user.currentDuePaise ?? 0) > 0 ? 'due' : 'all');
              setActiveTab('orders');
            }}
            onOpenNotifications={() => {
              loadBookings();
              setShowNotifications(true);
            }}
            onOpenSupport={() => setActiveTab('orders')}
            onLogout={handleLogout}
          />
        )}
        {activeTab === 'hub' && (
          <LocationScreen
            token={token}
            locations={locations}
            addresses={addresses}
            selectedLocation={selectedLocation}
            selectedAddress={selectedAddress}
            cartItemCount={cartStats.lineCount}
            onSelectLocation={handleSelectLocation}
            onAddressAdded={(addr) => setAddresses((prev) => [addr, ...prev])}
          />
        )}
      </View>

      {(activeTab === 'home' || activeTab === 'catalog') && !keyboardVisible && (
        <FloatingCartBar
          itemCount={cartStats.lineCount}
          totalUnitsText={cartStats.totalUnitsText}
          totalPaise={cartStats.totalPaise}
          locationName={selectedLocation.name}
          bottomOffset={bottomNavPad + 74}
          onPress={() => setShowCart(true)}
        />
      )}

      {!keyboardVisible && (
        <View
          pointerEvents="box-none"
          style={[styles.floatingNavWrap, { bottom: bottomNavPad }]}
        >
          <View style={styles.bottomNav}>
            {(
              [
                { id: 'home', label: t('tabs.home'), icon: 'home' },
                { id: 'catalog', label: t('tabs.catalog'), icon: 'grid' },
                { id: 'orders', label: t('tabs.orders'), icon: 'receipt', badge: bookings.length },
                { id: 'account', label: t('tabs.account'), icon: 'person' },
              ] as const
            ).map((t) => {
              const isActive = activeTab === t.id;
              return (
                <Pressable
                  key={t.id}
                  onPress={() => setActiveTab(t.id)}
                  style={(state: any) => [
                    styles.navItem,
                    isActive && styles.navItemActive,
                    !isActive && (state.pressed || state.hovered) && styles.navItemHover,
                  ]}
                >
                  <View style={{ position: 'relative' }}>
                    <Ionicons
                      name={isActive ? t.icon : (`${t.icon}-outline` as any)}
                      size={20}
                      color={isActive ? THEME.amberActiveIcon : THEME.mutedText}
                    />
                    {'badge' in t && t.badge > 0 && (
                      <View style={styles.ordersBadge}>
                        <Text style={styles.ordersBadgeText} maxFontSizeMultiplier={1.2}>
                          {t.badge}
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text
                    style={[styles.navText, isActive && styles.navTextActive]}
                    maxFontSizeMultiplier={1.2}
                    numberOfLines={1}
                  >
                    {t.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      )}
      <NotificationsSheet
        visible={showNotifications}
        notifications={notifications}
        loading={loadingBookings}
        onRefresh={loadBookings}
        onClose={() => setShowNotifications(false)}
        onMarkRead={handleMarkNotificationRead}
        onMarkAllRead={handleMarkAllNotificationsRead}
        onOpenOrder={() => setActiveTab('orders')}
      />
      <NotificationToastHost queue={toastQueue} onDismiss={dismissToast} />
      <AppPreloader ready={!booting} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: THEME.bg,
    paddingTop: Platform.OS === 'android' ? RNStatusBar.currentHeight || 0 : 0,
  },
  bootCenter: { flex: 1, backgroundColor: THEME.bg, alignItems: 'center', justifyContent: 'center', gap: 12 },
  bootText: { color: THEME.charcoal, fontWeight: '700' },
  topStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: THEME.bg,
    gap: 10,
  },
  offlineBanner: {
    backgroundColor: '#FDF0D5',
    borderBottomWidth: 1,
    borderBottomColor: '#E8C589',
    paddingHorizontal: 16,
    paddingVertical: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  offlineBannerText: { fontSize: 11.5, fontWeight: '700', color: '#7C4D00' },
  brandCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME.pear,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandInitial: { color: THEME.pearText, fontWeight: '800', fontSize: 14 },
  bellCircleBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: THEME.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellCountBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: THEME.pear,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  bellCountText: { fontSize: 10, fontWeight: '800', color: THEME.pearText },
  topRightPills: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  syncPill: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  syncLive: { backgroundColor: THEME.softSageTint },
  syncWarn: { backgroundColor: THEME.softAmberTint },
  syncText: { fontSize: 11, fontWeight: '800' },
  dot: { width: 7, height: 7, borderRadius: 99 },
  topUser: { fontSize: 14.5, fontWeight: '800', color: THEME.charcoal, flexShrink: 1 },
  hubCode: {
    flexShrink: 0,
    fontSize: 11,
    fontWeight: '800',
    color: THEME.pearText,
    backgroundColor: THEME.softAmberTint,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 99,
  },
  floatingNavWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    backgroundColor: 'transparent',
    zIndex: 40,
  },
  bottomNav: {
    height: 64,
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: 32,
    borderWidth: 1,
    borderColor: '#E8E0D5',
    paddingHorizontal: 8,
    paddingVertical: 6,
    shadowColor: '#1E1B16',
    shadowOpacity: 0.12,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10,
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    minHeight: 44,
    borderRadius: 22,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  navItemActive: {
    backgroundColor: THEME.softAmberTint,
  },
  navItemHover: {
    backgroundColor: THEME.hoverAmber,
  },
  ordersBadge: {
    position: 'absolute',
    top: -6,
    right: -10,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: THEME.pear,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  ordersBadgeText: { fontSize: 9, fontWeight: '800', color: THEME.pearText },
  navText: { fontSize: 11, fontWeight: '600', color: THEME.mutedText },
  navTextActive: { color: THEME.amberActiveIcon, fontWeight: '800' },
});
