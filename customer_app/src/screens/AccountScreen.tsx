import React, { useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandLogo } from '../components/BrandLogo';
import { useLanguage } from '../i18n/LanguageContext';
import { THEME, formatRupees } from '../theme';
import { DEFAULT_API_BASE_URL, customerApi, getApiBaseUrl, setApiBaseUrl } from '../../services/api';
import { setLocalItem } from '../../services/localDb';
import type { Location, User } from '../../types';

interface Props {
  token: string;
  user: User;
  location: Location;
  unreadCount: number;
  onProfileUpdated: (user: User) => void;
  onOpenAddresses: () => void;
  onOpenInvoices: () => void;
  onOpenNotifications: () => void;
  onOpenSupport: () => void;
  onLogout: () => void;
}

type AccountSubpage = 'menu' | 'profile' | 'about';

export function AccountScreen({
  token,
  user,
  location,
  unreadCount,
  onProfileUpdated,
  onOpenAddresses,
  onOpenInvoices,
  onOpenNotifications,
  onOpenSupport,
  onLogout,
}: Props) {
  const { lang, setLang, t } = useLanguage();
  const [subpage, setSubpage] = useState<AccountSubpage>('menu');

  const [shopName, setShopName] = useState(user.shopName || user.name);
  const [ownerName, setOwnerName] = useState(user.ownerName || '');
  const [gstin, setGstin] = useState(user.gstin || '');
  const [saving, setSaving] = useState(false);
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());

  const handleSaveServerUrl = async (nextUrl: string) => {
    const normalized = setApiBaseUrl(nextUrl);
    setServerUrl(normalized);
    await setLocalItem('server_url', normalized);
    Alert.alert('Server URL Saved', `App will now connect to:\n${normalized}`);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await customerApi.updateProfile(token, {
        shopName: shopName.trim(),
        ownerName: ownerName.trim(),
        gstin: gstin.trim() || null,
      });
      onProfileUpdated(res.user);
      Alert.alert('Saved', 'Shop profile updated.');
      setSubpage('menu');
    } catch (err: any) {
      Alert.alert('Error', err.message);
    } finally {
      setSaving(false);
    }
  };

  if (subpage === 'profile') {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <TouchableOpacity style={styles.backRow} onPress={() => setSubpage('menu')}>
          <Ionicons name="chevron-back" size={20} color={THEME.charcoal} />
          <Text style={styles.backText}>Account</Text>
        </TouchableOpacity>
        <Text style={styles.subTitle}>Shop profile</Text>

        <View style={styles.card}>
          <Text style={styles.label}>Shop Name</Text>
          <TextInput
            style={styles.input}
            placeholder="Shop Name"
            placeholderTextColor="#6B7280"
            value={shopName}
            onChangeText={setShopName}
          />
          <Text style={styles.label}>Owner Name</Text>
          <TextInput
            style={styles.input}
            placeholder="Owner Name"
            placeholderTextColor="#6B7280"
            value={ownerName}
            onChangeText={setOwnerName}
          />
          <Text style={styles.label}>GSTIN (Optional)</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g. 19AABCU9603R1ZM"
            placeholderTextColor="#6B7280"
            value={gstin}
            onChangeText={setGstin}
            autoCapitalize="characters"
          />
          <TouchableOpacity style={styles.primaryBtn} onPress={handleSave} disabled={saving}>
            <Text style={styles.primaryBtnText}>{saving ? 'Saving...' : 'Save Shop Profile'}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    );
  }

  if (subpage === 'about') {
    return (
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        <TouchableOpacity style={styles.backRow} onPress={() => setSubpage('menu')}>
          <Ionicons name="chevron-back" size={20} color={THEME.charcoal} />
          <Text style={styles.backText}>Account</Text>
        </TouchableOpacity>
        <Text style={styles.subTitle}>About & server</Text>

        <View style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 10 }}>
            <BrandLogo size={72} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.sectionTitle, { marginBottom: 2 }]}>M. I. Traders</Text>
              <Text style={styles.aboutText}>Wholesale Grocery Store · v1.0.0</Text>
              <Text style={[styles.aboutText, { marginTop: 2 }]}>Support Desk: +91 90000 00001</Text>
            </View>
          </View>
          <Text style={styles.aboutText}>Active Godown: {location.name} ({location.code})</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Server Connection</Text>
          <Text style={styles.label}>Backend / Tunnel URL</Text>
          <TextInput
            style={styles.input}
            value={serverUrl}
            onChangeText={setServerUrl}
            placeholder="https://....trycloudflare.com"
            placeholderTextColor="#6B7280"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
            <TouchableOpacity
              style={[styles.primaryBtn, { flex: 1, marginTop: 0 }]}
              onPress={() => handleSaveServerUrl(serverUrl)}
            >
              <Text style={styles.primaryBtnText}>Save Server URL</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.secondaryBtn, { paddingHorizontal: 16 }]}
              onPress={() => handleSaveServerUrl(DEFAULT_API_BASE_URL)}
            >
              <Text style={styles.secondaryBtnText}>Reset</Text>
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>
    );
  }

  const initial = (user.shopName || user.name || 'S').slice(0, 1).toUpperCase();
  const duePaise = user.currentDuePaise ?? 0;

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      {/* MODERN LAYERED WARM HARVEST HERO CARD */}
      <View style={styles.heroCard}>
        {/* Layered gradient-feel surfaces & right-edge curved geometry */}
        <View style={styles.heroTopGlow} />
        <View style={styles.heroBottomDepth} />
        <View style={styles.heroArcOuter} />
        <View style={styles.heroArcInner} />

        {/* Top Identity Row */}
        <View style={styles.heroIdentityRow}>
          <View style={styles.avatarRing}>
            <View style={styles.avatarCircle}>
              <Text style={styles.avatarInitial}>{initial}</Text>
            </View>
            <View style={styles.verifiedDot} />
          </View>

          <View style={{ flex: 1 }}>
            <Text style={styles.heroShop} numberOfLines={1}>
              {user.shopName || user.name}
            </Text>
            <Text style={styles.heroMeta} numberOfLines={1}>
              {user.ownerName || user.name} · +91 {user.phone}
            </Text>
            <View style={styles.heroLocChip}>
              <Ionicons name="location" size={12} color="#1E1B16" />
              <Text style={styles.heroLocText} numberOfLines={1}>
                {location.name} · {location.code}
                {user.gstin ? ` · ${user.gstin}` : ''}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.heroEditBtn}
            onPress={() => setSubpage('profile')}
            accessibilityLabel="Edit shop profile"
          >
            <Ionicons name="pencil" size={16} color="#1E1B16" />
          </TouchableOpacity>
        </View>

        {/* Embedded Glassmorphic KPI / Status Strip */}
        <View style={styles.kpiStrip}>
          <View style={styles.kpiCol}>
            <Text style={styles.kpiLabel}>BILLING</Text>
            <View style={styles.kpiBadge}>
              <Text style={styles.kpiBadgeText}>{user.customerType || 'DAILY'}</Text>
            </View>
          </View>

          <View style={styles.kpiDivider} />

          <View style={[styles.kpiCol, { flex: 1.3 }]}>
            <Text style={styles.kpiLabel}>OUTSTANDING DUE</Text>
            <Text
              style={[
                styles.kpiDueVal,
                { color: duePaise > 0 ? '#C64632' : '#3D5A45' },
              ]}
              numberOfLines={1}
            >
              {duePaise > 0 ? formatRupees(duePaise) : 'All Clear'}
            </Text>
          </View>

          <TouchableOpacity
            style={styles.kpiActionBtn}
            onPress={onOpenInvoices}
            activeOpacity={0.85}
          >
            <Text style={styles.kpiActionText}>Pay / Bills →</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* MENU CARD 1 — BUSINESS & ACCOUNT */}
      <Text style={styles.groupLabel}>Business & account</Text>
      <View style={styles.menuCard}>
        <TouchableOpacity style={styles.menuRow} onPress={() => setSubpage('profile')}>
          <View style={[styles.menuIconBox, { backgroundColor: THEME.softAmberTint }]}>
            <Ionicons name="storefront-outline" size={18} color={THEME.amberActiveIcon} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.menuTitle}>Shop profile</Text>
            <Text style={styles.menuSub}>Name, owner & GSTIN details</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={THEME.mutedText} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.menuRow} onPress={onOpenAddresses}>
          <View style={[styles.menuIconBox, { backgroundColor: THEME.softSageTint }]}>
            <Ionicons name="location-outline" size={18} color={THEME.deepSage} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.menuTitle}>Addresses & godown</Text>
            <Text style={styles.menuSub}>{location.name} ({location.code})</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={THEME.mutedText} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.menuRow} onPress={onOpenInvoices}>
          <View style={[styles.menuIconBox, { backgroundColor: THEME.softAmberTint }]}>
            <Ionicons name="receipt-outline" size={18} color={THEME.amberActiveIcon} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.menuTitle}>Invoices & bills</Text>
            <Text style={styles.menuSub}>POS bills, delivery invoices & PDF</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={THEME.mutedText} />
        </TouchableOpacity>
      </View>

      {/* MENU CARD 2 — PREFERENCES & SYSTEM */}
      <Text style={styles.groupLabel}>Preferences & system</Text>
      <View style={styles.menuCard}>
        <View style={styles.menuRow}>
          <View style={[styles.menuIconBox, { backgroundColor: THEME.softSageTint }]}>
            <Ionicons name="language-outline" size={18} color={THEME.deepSage} />
          </View>
          <Text style={[styles.menuTitle, { flex: 1 }]}>{t('common.language')}</Text>
          <View style={styles.langTrack} accessibilityRole="radiogroup">
            {(['en', 'hi'] as const).map((code) => {
              const active = lang === code;
              return (
                <Pressable
                  key={code}
                  onPress={() => setLang(code)}
                  style={[styles.langPill, active && styles.langPillActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  hitSlop={6}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.langText, active && styles.langTextActive]}
                  >
                    {code === 'en' ? 'English' : 'हिन्दी'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.menuRow} onPress={onOpenNotifications}>
          <View style={[styles.menuIconBox, { backgroundColor: THEME.softAmberTint }]}>
            <Ionicons name="notifications-outline" size={18} color={THEME.amberActiveIcon} />
          </View>
          <Text style={[styles.menuTitle, { flex: 1 }]}>{t('notifications.title')}</Text>
          {unreadCount > 0 && (
            <View style={styles.notifCountPill}>
              <Text style={styles.notifCountText}>{unreadCount}</Text>
            </View>
          )}
          <Ionicons name="chevron-forward" size={18} color={THEME.mutedText} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.menuRow} onPress={onOpenSupport}>
          <View style={[styles.menuIconBox, { backgroundColor: THEME.softSageTint }]}>
            <Ionicons name="help-buoy-outline" size={18} color={THEME.deepSage} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.menuTitle}>Help & support</Text>
            <Text style={styles.menuSub}>Order issues & support threads</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={THEME.mutedText} />
        </TouchableOpacity>

        <View style={styles.divider} />

        <TouchableOpacity style={styles.menuRow} onPress={() => setSubpage('about')}>
          <View style={[styles.menuIconBox, { backgroundColor: THEME.softAmberTint }]}>
            <Ionicons name="information-circle-outline" size={18} color={THEME.amberActiveIcon} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.menuTitle}>About</Text>
            <Text style={styles.menuSub}>App info & server URL settings</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={THEME.mutedText} />
        </TouchableOpacity>
      </View>

      {/* LOGOUT */}
      <TouchableOpacity style={styles.logoutRowBtn} onPress={onLogout}>
        <Ionicons name="log-out-outline" size={18} color={THEME.tomato} />
        <Text style={styles.logoutText}>Log out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.bg },
  content: { padding: 16, paddingBottom: 140 },
  heroCard: {
    backgroundColor: '#E89B2D',
    borderRadius: 24,
    padding: 16,
    marginBottom: 18,
    overflow: 'hidden',
    position: 'relative',
    shadowColor: '#B86E0D',
    shadowOpacity: 0.22,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  heroTopGlow: {
    position: 'absolute',
    top: -40,
    left: -30,
    width: 220,
    height: 150,
    borderRadius: 100,
    backgroundColor: 'rgba(245, 188, 98, 0.55)',
  },
  heroBottomDepth: {
    position: 'absolute',
    bottom: -40,
    right: -20,
    width: 220,
    height: 140,
    borderRadius: 90,
    backgroundColor: 'rgba(217, 133, 28, 0.5)',
  },
  heroArcOuter: {
    position: 'absolute',
    right: -46,
    top: -34,
    width: 156,
    height: 156,
    borderRadius: 78,
    borderWidth: 16,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroArcInner: {
    position: 'absolute',
    right: -12,
    top: 10,
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(255, 255, 255, 0.10)',
  },
  heroIdentityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 14,
  },
  avatarRing: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.65)',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#1E1B16',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifiedDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#3D5A45',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
  avatarInitial: { color: '#FFFFFF', fontSize: 22, fontWeight: '800' },
  heroShop: { fontSize: 21, fontWeight: '800', color: '#1E1B16' },
  heroMeta: { fontSize: 13, fontWeight: '600', color: '#3A2B14', marginTop: 2 },
  heroLocChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99,
    marginTop: 6,
  },
  heroLocText: { fontSize: 11, fontWeight: '700', color: '#1E1B16' },
  heroEditBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  kpiStrip: {
    backgroundColor: 'rgba(255, 255, 255, 0.88)',
    borderRadius: 16,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  kpiCol: { flex: 1 },
  kpiLabel: {
    fontSize: 9.5,
    fontWeight: '800',
    color: '#6F675C',
    letterSpacing: 0.6,
    marginBottom: 3,
  },
  kpiBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FDF0D5',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  kpiBadgeText: { fontSize: 11, fontWeight: '800', color: '#C97A10' },
  kpiDivider: { width: 1, height: 28, backgroundColor: '#E7E0D3' },
  kpiDueVal: {
    fontSize: 14.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  kpiActionBtn: {
    backgroundColor: '#1E1B16',
    borderRadius: 99,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  kpiActionText: { color: '#FFFFFF', fontSize: 11.5, fontWeight: '800' },
  groupLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.mutedText,
    marginBottom: 8,
    marginLeft: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  menuCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: THEME.border,
    marginBottom: 18,
    overflow: 'hidden',
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  menuIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuTitle: { fontSize: 14, fontWeight: '700', color: THEME.charcoal },
  menuSub: { fontSize: 11.5, color: THEME.mutedText, marginTop: 1 },
  divider: { height: 1, backgroundColor: THEME.border, marginLeft: 62 },
  langTrack: {
    flexDirection: 'row',
    backgroundColor: THEME.trackBg,
    borderRadius: 99,
    padding: 3,
  },
  langPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 },
  langPillActive: { backgroundColor: '#FFFFFF' },
  langText: { fontSize: 11.5, fontWeight: '700', color: THEME.mutedText },
  langTextActive: { color: THEME.charcoal, fontWeight: '800' },
  notifCountPill: {
    backgroundColor: THEME.pear,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 99,
  },
  notifCountText: { fontSize: 11, fontWeight: '800', color: THEME.pearText },
  logoutRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
  },
  logoutText: { color: THEME.tomato, fontWeight: '800', fontSize: 14 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 10 },
  backText: { fontSize: 14, fontWeight: '700', color: THEME.charcoal },
  subTitle: { fontSize: 22, fontWeight: '800', color: THEME.charcoal, marginBottom: 14 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.border,
    marginBottom: 14,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: THEME.charcoal, marginBottom: 8 },
  aboutText: { fontSize: 12.5, color: THEME.mutedText },
  label: { fontSize: 12, fontWeight: '700', color: THEME.charcoal, marginTop: 8, marginBottom: 4 },
  input: {
    backgroundColor: THEME.bg,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: '#1E1B16',
  },
  primaryBtn: {
    backgroundColor: THEME.pear,
    borderRadius: 99,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  primaryBtnText: { color: THEME.pearText, fontWeight: '800', fontSize: 14 },
  secondaryBtn: {
    backgroundColor: THEME.trackBg,
    borderRadius: 99,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { color: THEME.charcoal, fontWeight: '700', fontSize: 13 },
});
