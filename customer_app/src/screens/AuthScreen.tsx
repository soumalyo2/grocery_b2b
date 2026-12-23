import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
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
import { THEME } from '../theme';
import { customerApi, getApiBaseUrl, setApiBaseUrl } from '../../services/api';
import { setLocalItem } from '../../services/localDb';
import type { User } from '../../types';

interface Props {
  onAuthenticated: (token: string, user: User) => void;
}

const PINCODE_GODOWN_MAP: Record<string, { id: string; code: string; name: string; area: string }> = {
  '700001': { id: 'loc_kolkata', code: 'KOL', name: 'Kolkata Central', area: 'Burrabazar / BBD Bagh' },
  '700007': { id: 'loc_kolkata', code: 'KOL', name: 'Kolkata Central', area: 'Posta Wholesale Market' },
  '700012': { id: 'loc_kolkata', code: 'KOL', name: 'Kolkata Central', area: 'Bowbazar / Central Ave' },
  '711101': { id: 'loc_howrah', code: 'HWH', name: 'Howrah Hub', area: 'Howrah Maidan / Kadamtala' },
  '711106': { id: 'loc_howrah', code: 'HWH', name: 'Howrah Hub', area: 'Salkia / Ghusuri' },
  '700124': { id: 'loc_n24p', code: 'N24', name: 'North 24 Parganas', area: 'Barasat Colony More' },
  '700126': { id: 'loc_n24p', code: 'N24', name: 'North 24 Parganas', area: 'Madhyamgram Chowmatha' },
};

const GODOWN_OPTIONS = [
  { id: 'loc_kolkata', code: 'KOL', name: 'Kolkata Central' },
  { id: 'loc_howrah', code: 'HWH', name: 'Howrah Hub' },
  { id: 'loc_n24p', code: 'N24', name: 'North 24 Parganas' },
];

const ADDRESS_LABELS = ['Main Shop', 'Godown', 'Branch'];

export function AuthScreen({ onAuthenticated }: Props) {
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [regStep, setRegStep] = useState<1 | 2>(1);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [isExisting, setIsExisting] = useState(true);
  const [demoNote, setDemoNote] = useState('');

  // Step 1: Shop Details
  const [shopName, setShopName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [gstin, setGstin] = useState('');

  // Step 2: Delivery Address & Auto-Godown
  const [addrLabel, setAddrLabel] = useState('Main Shop');
  const [streetAddress, setStreetAddress] = useState('');
  const [pincode, setPincode] = useState('');
  const [manualGodownId, setManualGodownId] = useState<string>('loc_kolkata');
  const [pendingAuth, setPendingAuth] = useState<{ token: string; user: User } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServerUrl, setShowServerUrl] = useState(false);
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());
  const [serverSavedMsg, setServerSavedMsg] = useState<string | null>(null);

  const scrollRef = useRef<ScrollView>(null);
  const otpInputRef = useRef<TextInput>(null);
  const shopNameRef = useRef<TextInput>(null);
  const ownerNameRef = useRef<TextInput>(null);
  const gstinRef = useRef<TextInput>(null);
  const streetRef = useRef<TextInput>(null);
  const pincodeRef = useRef<TextInput>(null);

  const scrollInputIntoView = () => {
    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 120);
  };

  const pincodeTrimmed = pincode.trim();
  const autoResolvedGodown = useMemo(
    () => (pincodeTrimmed.length === 6 ? PINCODE_GODOWN_MAP[pincodeTrimmed] ?? null : null),
    [pincodeTrimmed]
  );

  const handleSaveServerUrl = async () => {
    const normalized = setApiBaseUrl(serverUrl);
    setServerUrl(normalized);
    await setLocalItem('server_url', normalized);
    setServerSavedMsg('Server URL updated');
    setTimeout(() => setServerSavedMsg(null), 2000);
  };

  const handleSendOtp = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await customerApi.sendOtp(phone.trim());
      setIsExisting(res.isExistingCustomer);
      setDemoNote(res.demoOtpNote);
      setRegStep(1);
      setPendingAuth(null);
      setStep('otp');
    } catch (err: any) {
      setError(err.message || 'Could not send OTP');
    } finally {
      setLoading(false);
    }
  };

  const handleExistingVerify = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await customerApi.verifyOtp({
        phone: phone.trim(),
        otp: otp.trim(),
      });
      onAuthenticated(res.token, res.user);
    } catch (err: any) {
      setError(err.message || 'OTP verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleContinueToAddress = () => {
    setError(null);
    if (otp.trim().length < 6) {
      setError('Please enter the 6-digit OTP');
      return;
    }
    if (shopName.trim().length < 2) {
      setError('Please enter your Shop Name');
      return;
    }
    setRegStep(2);
  };

  const handleCompleteRegistration = async () => {
    setError(null);
    if (streetAddress.trim().length < 4) {
      setError('Please enter your full street address');
      return;
    }
    if (!/^\d{6}$/.test(pincodeTrimmed)) {
      setError('Please enter a valid 6-digit pincode');
      return;
    }

    setLoading(true);
    try {
      let auth = pendingAuth;
      if (!auth) {
        auth = await customerApi.verifyOtp({
          phone: phone.trim(),
          otp: otp.trim(),
          shopName: shopName.trim(),
          ownerName: ownerName.trim() || undefined,
          gstin: gstin.trim() || null,
        });
        setPendingAuth(auth);
      }

      const targetGodownId = autoResolvedGodown?.id ?? manualGodownId;
      const saved = await customerApi.addAddress(auth.token, {
        label: addrLabel,
        addressLine: streetAddress.trim(),
        area: autoResolvedGodown?.area ?? '',
        pincode: pincodeTrimmed,
        isDefault: true,
        locationId: targetGodownId,
      });

      const resolvedLocId = saved.address.resolvedLocationId || targetGodownId;
      await setLocalItem('selected_location_id', resolvedLocId);
      onAuthenticated(auth.token, auth.user);
    } catch (err: any) {
      setError(err.message || 'Could not save delivery address. Tap Retry.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 24 : 0}
    >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* SAGE GREEN CURVED TOP HEADER */}
        <View style={styles.sageHeader}>
          <BrandLogo size={54} />
          <Text style={styles.brand}>M. I. Traders</Text>
          <Text style={styles.subtitle}>Wholesale Grocery Store</Text>
        </View>

        {/* OVERLAPPING WHITE CARD */}
        <View style={styles.card}>
          {step === 'phone' ? (
            <>
              <Text style={styles.cardTitle}>Sign In or Register</Text>
              <Text style={styles.cardSub}>Enter your 10-digit mobile number to receive a demo OTP.</Text>

              <Text style={styles.label}>Mobile Number</Text>
              <View style={styles.phoneRow}>
                <View style={styles.prefixBox}>
                  <Text style={styles.prefixText}>+91</Text>
                </View>
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  placeholder="9830012345"
                  placeholderTextColor="#6B7280"
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  maxLength={10}
                  returnKeyType="done"
                  onFocus={scrollInputIntoView}
                  onSubmitEditing={handleSendOtp}
                />
              </View>

              {error && <Text style={styles.errorText}>{error}</Text>}

              <TouchableOpacity style={styles.submitBtn} onPress={handleSendOtp} disabled={loading}>
                {loading ? <ActivityIndicator color="#1E1B16" /> : <Text style={styles.submitText}>Send OTP</Text>}
              </TouchableOpacity>
            </>
          ) : isExisting ? (
            <>
              <Text style={styles.cardTitle}>Verify OTP to Login</Text>
              <View style={styles.demoBanner}>
                <Ionicons name="information-circle" size={16} color={THEME.deepSage} />
                <Text style={styles.demoText}>{demoNote}</Text>
              </View>

              <Text style={styles.label}>6-Digit OTP</Text>
              <Pressable onPress={() => otpInputRef.current?.focus()} style={styles.otpBoxesRow}>
                {[0, 1, 2, 3, 4, 5].map((idx) => (
                  <View
                    key={idx}
                    style={[
                      styles.otpBox,
                      otp.length === idx && styles.otpBoxActive,
                      otp[idx] ? styles.otpBoxFilled : null,
                    ]}
                  >
                    <Text style={styles.otpDigit}>{otp[idx] || ''}</Text>
                  </View>
                ))}
              </Pressable>
              <TextInput
                ref={otpInputRef}
                value={otp}
                onChangeText={(t) => setOtp(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                style={styles.hiddenOtpInput}
                autoFocus
                onSubmitEditing={handleExistingVerify}
              />

              {error && <Text style={styles.errorText}>{error}</Text>}

              <TouchableOpacity style={styles.submitBtn} onPress={handleExistingVerify} disabled={loading}>
                {loading ? <ActivityIndicator color="#1E1B16" /> : <Text style={styles.submitText}>Verify & Continue</Text>}
              </TouchableOpacity>

              <TouchableOpacity style={styles.backLink} onPress={() => { setStep('phone'); setError(null); }}>
                <Text style={styles.backLinkText}>Change Phone Number</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              {/* NEW USER 2-STEP PROGRESS INDICATOR */}
              <View style={styles.progressStepsRow}>
                <View style={[styles.stepPill, regStep === 1 && styles.stepPillActive]}>
                  <Text style={[styles.stepPillText, regStep === 1 && styles.stepPillTextActive]}>
                    1 · Shop Details
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={14} color={THEME.mutedText} />
                <View style={[styles.stepPill, regStep === 2 && styles.stepPillActive]}>
                  <Text style={[styles.stepPillText, regStep === 2 && styles.stepPillTextActive]}>
                    2 · Delivery Address
                  </Text>
                </View>
              </View>

              {regStep === 1 ? (
                <>
                  <Text style={styles.cardTitle}>Complete Shop Registration</Text>
                  <View style={styles.demoBanner}>
                    <Ionicons name="information-circle" size={16} color={THEME.deepSage} />
                    <Text style={styles.demoText}>{demoNote}</Text>
                  </View>

                  <Text style={styles.label}>6-Digit OTP</Text>
                  <Pressable onPress={() => otpInputRef.current?.focus()} style={styles.otpBoxesRow}>
                    {[0, 1, 2, 3, 4, 5].map((idx) => (
                      <View
                        key={idx}
                        style={[
                          styles.otpBox,
                          otp.length === idx && styles.otpBoxActive,
                          otp[idx] ? styles.otpBoxFilled : null,
                        ]}
                      >
                        <Text style={styles.otpDigit}>{otp[idx] || ''}</Text>
                      </View>
                    ))}
                  </Pressable>
                  <TextInput
                    ref={otpInputRef}
                    value={otp}
                    onChangeText={(t) => setOtp(t.replace(/\D/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    style={styles.hiddenOtpInput}
                    returnKeyType="next"
                    onSubmitEditing={() => shopNameRef.current?.focus()}
                  />

                  <Text style={styles.label}>Shop Name *</Text>
                  <TextInput
                    ref={shopNameRef}
                    style={styles.input}
                    placeholder="e.g. Maa Tara Bhandar"
                    placeholderTextColor="#6B7280"
                    value={shopName}
                    onChangeText={setShopName}
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onFocus={scrollInputIntoView}
                    onSubmitEditing={() => ownerNameRef.current?.focus()}
                  />

                  <Text style={styles.label}>Owner Name</Text>
                  <TextInput
                    ref={ownerNameRef}
                    style={styles.input}
                    placeholder="e.g. Subrata Das"
                    placeholderTextColor="#6B7280"
                    value={ownerName}
                    onChangeText={setOwnerName}
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onFocus={scrollInputIntoView}
                    onSubmitEditing={() => gstinRef.current?.focus()}
                  />

                  <Text style={styles.label}>GSTIN (Optional)</Text>
                  <TextInput
                    ref={gstinRef}
                    style={styles.input}
                    placeholder="e.g. 19AABCU9603R1ZM"
                    placeholderTextColor="#6B7280"
                    value={gstin}
                    onChangeText={setGstin}
                    autoCapitalize="characters"
                    returnKeyType="done"
                    onFocus={scrollInputIntoView}
                    onSubmitEditing={handleContinueToAddress}
                  />
                  <Text style={styles.helperText}>Leave blank for retail/exempt bills</Text>

                  {error && <Text style={styles.errorText}>{error}</Text>}

                  <TouchableOpacity style={styles.submitBtn} onPress={handleContinueToAddress}>
                    <Text style={styles.submitText}>Next: Delivery Address →</Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.backLink} onPress={() => { setStep('phone'); setError(null); }}>
                    <Text style={styles.backLinkText}>Change Phone Number</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <Text style={styles.cardTitle}>Delivery Address &amp; Godown</Text>
                  <Text style={styles.cardSub}>
                    Enter your shop address &amp; pincode to auto-assign your fulfillment hub.
                  </Text>

                  <Text style={styles.label}>Address Label</Text>
                  <View style={styles.chipRow}>
                    {ADDRESS_LABELS.map((lbl) => (
                      <TouchableOpacity
                        key={lbl}
                        style={[styles.choiceChip, addrLabel === lbl && styles.choiceChipActive]}
                        onPress={() => setAddrLabel(lbl)}
                      >
                        <Text style={[styles.choiceChipText, addrLabel === lbl && styles.choiceChipTextActive]}>
                          {lbl}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.label}>Full Street Address *</Text>
                  <TextInput
                    ref={streetRef}
                    style={styles.input}
                    placeholder="Shop no., street, landmark"
                    placeholderTextColor="#6B7280"
                    value={streetAddress}
                    onChangeText={setStreetAddress}
                    returnKeyType="next"
                    blurOnSubmit={false}
                    onFocus={scrollInputIntoView}
                    onSubmitEditing={() => pincodeRef.current?.focus()}
                  />

                  <Text style={styles.label}>6-Digit Pincode *</Text>
                  <TextInput
                    ref={pincodeRef}
                    style={[styles.input, { fontVariant: ['tabular-nums'] }]}
                    placeholder="e.g. 711101"
                    placeholderTextColor="#6B7280"
                    value={pincode}
                    onChangeText={(t) => setPincode(t.replace(/\D/g, '').slice(0, 6))}
                    keyboardType="number-pad"
                    maxLength={6}
                    returnKeyType="done"
                    onFocus={scrollInputIntoView}
                    onSubmitEditing={handleCompleteRegistration}
                  />

                  {/* Live Serviceability & Auto-Godown Preview */}
                  {pincodeTrimmed.length === 6 && (
                    autoResolvedGodown ? (
                      <View style={styles.resolvedSagePill}>
                        <Ionicons name="checkmark-circle" size={16} color={THEME.deepSage} />
                        <Text style={styles.resolvedSageText}>
                          Assigned to {autoResolvedGodown.name} ({autoResolvedGodown.code})
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.fallbackAmberBox}>
                        <Text style={styles.fallbackAmberText}>
                          Standard pincode not matched — pick your preferred godown:
                        </Text>
                        <View style={styles.chipRow}>
                          {GODOWN_OPTIONS.map((g) => (
                            <TouchableOpacity
                              key={g.id}
                              style={[styles.choiceChip, manualGodownId === g.id && styles.choiceChipActive]}
                              onPress={() => setManualGodownId(g.id)}
                            >
                              <Text style={[styles.choiceChipText, manualGodownId === g.id && styles.choiceChipTextActive]}>
                                {g.code} · {g.name}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )
                  )}

                  {error && <Text style={styles.errorText}>{error}</Text>}

                  <TouchableOpacity style={styles.submitBtn} onPress={handleCompleteRegistration} disabled={loading}>
                    {loading ? (
                      <ActivityIndicator color="#1E1B16" />
                    ) : (
                      <Text style={styles.submitText}>
                        {pendingAuth ? 'Retry Saving Address →' : 'Complete Setup & Start Ordering →'}
                      </Text>
                    )}
                  </TouchableOpacity>

                  {!pendingAuth && (
                    <TouchableOpacity style={styles.backLink} onPress={() => { setRegStep(1); setError(null); }}>
                      <Text style={styles.backLinkText}>← Back to Shop Details</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}
            </>
          )}
        </View>

        <View style={styles.serverWrap}>
          <TouchableOpacity
            style={styles.serverToggle}
            onPress={() => setShowServerUrl((v) => !v)}
          >
            <Ionicons name="server-outline" size={14} color={THEME.mutedText} />
            <Text style={styles.serverToggleText} numberOfLines={1}>
              Server: {getApiBaseUrl()}
            </Text>
            <Ionicons name={showServerUrl ? 'chevron-up' : 'chevron-down'} size={14} color={THEME.mutedText} />
          </TouchableOpacity>
          {showServerUrl && (
            <View style={styles.serverBox}>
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
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' }}>
                <TouchableOpacity style={styles.serverSaveBtn} onPress={handleSaveServerUrl}>
                  <Text style={styles.serverSaveText}>Save URL</Text>
                </TouchableOpacity>
                {serverSavedMsg && <Text style={{ fontSize: 12, color: THEME.sageDeep, fontWeight: '700' }}>{serverSavedMsg}</Text>}
              </View>
            </View>
          )}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.ivoryBg },
  scroll: { flexGrow: 1, paddingBottom: 48 },
  sageHeader: {
    backgroundColor: '#5B7F67',
    paddingTop: 48,
    paddingBottom: 46,
    paddingHorizontal: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    alignItems: 'center',
  },
  brand: { fontSize: 24, fontWeight: '800', color: '#FFFFFF', marginTop: 10 },
  subtitle: { fontSize: 12.5, color: '#F4D3A1', fontWeight: '700', marginTop: 3 },
  card: {
    backgroundColor: THEME.cardBg,
    borderRadius: 24,
    padding: 20,
    marginHorizontal: 16,
    marginTop: -24,
    borderWidth: 1,
    borderColor: THEME.border,
    shadowColor: '#1E1B16',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  cardTitle: { fontSize: 18, fontWeight: '800', color: THEME.charcoal },
  cardSub: { fontSize: 12, color: THEME.mutedText, marginTop: 4, marginBottom: 14 },
  phoneRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  prefixBox: {
    backgroundColor: THEME.surfaceMuted,
    borderWidth: 1,
    borderColor: THEME.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  prefixText: { fontSize: 15, fontWeight: '800', color: THEME.charcoal },
  otpBoxesRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  otpBox: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.ivoryBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  otpBoxActive: { borderColor: THEME.pear, borderWidth: 2 },
  otpBoxFilled: { backgroundColor: '#FDF0D5', borderColor: THEME.pear },
  otpDigit: { fontSize: 18, fontWeight: '800', color: THEME.charcoal },
  hiddenOtpInput: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  progressStepsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 14,
  },
  stepPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 99,
    backgroundColor: THEME.surfaceMuted,
  },
  stepPillActive: { backgroundColor: '#FDF0D5' },
  stepPillText: { fontSize: 11, fontWeight: '700', color: THEME.mutedText },
  stepPillTextActive: { color: THEME.amberActiveIcon, fontWeight: '800' },
  demoBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: THEME.softSageTint, padding: 10, borderRadius: 10, marginVertical: 10 },
  demoText: { fontSize: 12, fontWeight: '700', color: THEME.deepSage, flex: 1 },
  label: { fontSize: 12, fontWeight: '700', color: THEME.charcoal, marginBottom: 5, marginTop: 10 },
  helperText: { fontSize: 11, color: THEME.mutedText, marginTop: 4 },
  input: { backgroundColor: THEME.ivoryBg, borderWidth: 1, borderColor: THEME.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, color: '#1E1B16' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  choiceChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 99,
    borderWidth: 1,
    borderColor: THEME.border,
    backgroundColor: THEME.ivoryBg,
  },
  choiceChipActive: { backgroundColor: THEME.pear, borderColor: THEME.pear },
  choiceChipText: { fontSize: 12, fontWeight: '700', color: THEME.charcoal },
  choiceChipTextActive: { color: THEME.pearText, fontWeight: '800' },
  resolvedSagePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.softSageTint,
    borderRadius: 12,
    padding: 10,
    marginTop: 10,
  },
  resolvedSageText: { fontSize: 12.5, fontWeight: '800', color: THEME.deepSage },
  fallbackAmberBox: {
    backgroundColor: '#FDF0D5',
    borderRadius: 12,
    padding: 10,
    marginTop: 10,
    gap: 6,
  },
  fallbackAmberText: { fontSize: 12, fontWeight: '700', color: '#7C4D00' },
  errorText: { color: THEME.redText, fontSize: 12, fontWeight: '600', marginTop: 10 },
  submitBtn: { backgroundColor: THEME.pear, borderRadius: 99, paddingVertical: 14, alignItems: 'center', marginTop: 16 },
  submitText: { color: THEME.pearText, fontWeight: '800', fontSize: 14.5 },
  backLink: { alignItems: 'center', marginTop: 14 },
  backLinkText: { color: THEME.deepSage, fontWeight: '700', fontSize: 13 },
  serverWrap: { marginTop: 14, paddingHorizontal: 16 },
  serverToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8 },
  serverToggleText: { fontSize: 11.5, color: THEME.mutedText, maxWidth: '80%' },
  serverBox: { backgroundColor: THEME.cardBg, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: THEME.border, marginTop: 4 },
  serverSaveBtn: { backgroundColor: THEME.pear, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  serverSaveText: { color: THEME.pearText, fontWeight: '800', fontSize: 12 },
});
