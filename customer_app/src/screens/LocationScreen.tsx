import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '../theme';
import { customerApi } from '../../services/api';
import type { CustomerAddress, Location } from '../../types';

interface Props {
  token: string;
  locations: Location[];
  addresses: CustomerAddress[];
  selectedLocation: Location | null;
  selectedAddress: CustomerAddress | null;
  cartItemCount: number;
  onSelectLocation: (loc: Location, address?: CustomerAddress | null) => void;
  onAddressAdded: (addr: CustomerAddress) => void;
}

export function LocationScreen({
  token,
  locations,
  addresses,
  selectedLocation,
  selectedAddress,
  cartItemCount,
  onSelectLocation,
  onAddressAdded,
}: Props) {
  const [label, setLabel] = useState('Main Shop');
  const [addressLine, setAddressLine] = useState('');
  const [pincode, setPincode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const handleAddAddress = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await customerApi.addAddress(token, {
        label: label.trim() || 'Shop',
        addressLine: addressLine.trim(),
        area: '',
        pincode: pincode.trim(),
        isDefault: true,
      });
      setAddressLine('');
      setPincode('');
      onAddressAdded(res.address);
      const loc = locations.find((l) => l.id === res.address.resolvedLocationId);
      if (loc && cartItemCount === 0) {
        onSelectLocation(loc, res.address);
      }
    } catch (err: any) {
      setError(err.message || 'Could not resolve pincode');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Delivery Address & Godown</Text>
      <Text style={styles.subtitle}>
        Serviceable pincodes: 700001/700007 (Kolkata), 711101/711106 (Howrah), 700124/700126 (North 24 Parganas).
      </Text>

      {cartItemCount > 0 && selectedLocation && (
        <View style={styles.lockBanner}>
          <Ionicons name="lock-closed" size={18} color={THEME.amberText} />
          <Text style={styles.lockText}>
            Cart has {cartItemCount} line(s) from {selectedLocation.name}. Clear cart or confirm booking before switching godowns.
          </Text>
        </View>
      )}

      {addresses.length > 0 && (
        <View style={{ marginBottom: 18 }}>
          <Text style={styles.sectionTitle}>Saved Shop Addresses</Text>
          {addresses.map((addr) => {
            const loc = locations.find((l) => l.id === addr.resolvedLocationId);
            const isSelected = selectedAddress?.id === addr.id;
            const blocked = cartItemCount > 0 && loc && selectedLocation && loc.id !== selectedLocation.id;
            return (
              <TouchableOpacity
                key={addr.id}
                style={[styles.card, isSelected && styles.cardSelected, blocked && styles.cardBlocked]}
                onPress={() => {
                  if (!blocked && loc) onSelectLocation(loc, addr);
                }}
              >
                <Text style={styles.locName}>{addr.label} • {addr.pincode}</Text>
                <Text style={styles.locAddr}>{addr.addressLine}</Text>
                <Text style={styles.resolved}>Assigned Godown: {addr.resolvedLocationName}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View style={styles.formCard}>
        <Text style={styles.sectionTitle}>Add Delivery Address (Auto-Resolves Godown)</Text>

        <Text style={styles.fieldLabel}>Address Label</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. Main Shop, Branch 2"
          placeholderTextColor="#6B7280"
          value={label}
          onChangeText={setLabel}
        />

        <Text style={styles.fieldLabel}>Full Street Address</Text>
        <TextInput
          style={styles.input}
          placeholder="Shop no., street, landmark"
          placeholderTextColor="#6B7280"
          value={addressLine}
          onChangeText={setAddressLine}
        />

        <Text style={styles.fieldLabel}>6-Digit Pincode</Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. 700001"
          placeholderTextColor="#6B7280"
          value={pincode}
          onChangeText={setPincode}
          keyboardType="number-pad"
          maxLength={6}
        />

        {error && <Text style={styles.errorText}>{error}</Text>}
        <TouchableOpacity style={styles.btn} onPress={handleAddAddress} disabled={saving}>
          <Text style={styles.btnText}>{saving ? 'Checking Serviceability...' : 'Save Address & Resolve Godown'}</Text>
        </TouchableOpacity>
      </View>

      <Text style={styles.sectionTitle}>Or Select Godown Directly</Text>
      {locations.map((loc) => {
        const isSelected = selectedLocation?.id === loc.id;
        const blocked = cartItemCount > 0 && !isSelected;
        return (
          <TouchableOpacity
            key={loc.id}
            style={[styles.card, isSelected && styles.cardSelected, blocked && styles.cardBlocked]}
            onPress={() => {
              if (!blocked) onSelectLocation(loc, null);
            }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Text style={styles.locName}>{loc.name} ({loc.code})</Text>
                <Text style={styles.locAddr}>{loc.address}</Text>
              </View>
              {isSelected && <Ionicons name="checkmark-circle" size={22} color={THEME.forest} />}
            </View>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: THEME.ivoryBg },
  content: { padding: 16, paddingBottom: 40 },
  title: { fontSize: 21, fontWeight: '800', color: THEME.forest },
  subtitle: { fontSize: 12, color: THEME.mutedText, marginTop: 4, marginBottom: 14 },
  sectionTitle: { fontSize: 13, fontWeight: '800', color: THEME.charcoal, marginBottom: 8, marginTop: 6 },
  lockBanner: { flexDirection: 'row', gap: 10, backgroundColor: THEME.amberBg, padding: 12, borderRadius: 12, marginBottom: 14, alignItems: 'center' },
  lockText: { flex: 1, color: THEME.amberText, fontSize: 12, fontWeight: '600' },
  card: { backgroundColor: THEME.cardBg, borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1.5, borderColor: THEME.border },
  cardSelected: { borderColor: THEME.forest, backgroundColor: THEME.sageSoft },
  cardBlocked: { opacity: 0.5 },
  locName: { fontSize: 15, fontWeight: '700', color: THEME.charcoal },
  locAddr: { fontSize: 12, color: THEME.mutedText, marginTop: 2 },
  resolved: { fontSize: 12, fontWeight: '700', color: THEME.sage, marginTop: 4 },
  formCard: { backgroundColor: THEME.cardBg, borderRadius: 14, padding: 14, borderWidth: 1, borderColor: THEME.border, marginBottom: 18, gap: 6 },
  fieldLabel: { fontSize: 12, fontWeight: '700', color: '#1F2929', marginTop: 4 },
  input: { backgroundColor: THEME.ivoryBg, borderWidth: 1, borderColor: THEME.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: '#1F2929' },
  errorText: { color: THEME.redText, fontSize: 12, fontWeight: '600' },
  btn: { backgroundColor: THEME.forest, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  btnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
});
