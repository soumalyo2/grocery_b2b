import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LAYOUT, THEME, formatRupees } from '../src/theme';

interface Props {
  itemCount: number;
  totalUnitsText: string;
  totalPaise: number;
  locationName: string;
  bottomOffset?: number;
  onPress: () => void;
}

export function FloatingCartBar({
  itemCount,
  totalUnitsText,
  totalPaise,
  locationName,
  bottomOffset = 76,
  onPress,
}: Props) {
  const slideAnim = useRef(new Animated.Value(80)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(slideAnim, {
        toValue: itemCount > 0 ? 0 : 80,
        useNativeDriver: true,
        tension: 65,
        friction: 11,
      }),
      Animated.timing(opacityAnim, {
        toValue: itemCount > 0 ? 1 : 0,
        duration: 180,
        useNativeDriver: true,
      }),
    ]).start();
  }, [itemCount, slideAnim, opacityAnim]);

  if (itemCount <= 0) return null;

  return (
    <Animated.View
      style={[
        styles.wrapper,
        { bottom: bottomOffset, transform: [{ translateY: slideAnim }], opacity: opacityAnim },
      ]}
    >
      <TouchableOpacity style={styles.bar} activeOpacity={0.9} onPress={onPress}>
        <View style={styles.left}>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>{itemCount}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.titleText} numberOfLines={1}>
              {itemCount} {itemCount === 1 ? 'item' : 'items'} · {totalUnitsText}
            </Text>
            <Text style={styles.metaText} numberOfLines={1}>
              {formatRupees(totalPaise)} · {locationName}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={{ fontWeight: '800', fontSize: 13, color: THEME.pearText }}>View cart</Text>
          <View style={[styles.ctaIcon, { backgroundColor: '#1E1B16', borderRadius: 99, width: 30, height: 30, alignItems: 'center', justifyContent: 'center' }]}>
            <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 76,
    zIndex: 20,
  },
  bar: {
    minHeight: LAYOUT.minTouch + 10,
    backgroundColor: THEME.pear,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#1F1A12',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 8,
  },
  left: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  countBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: THEME.storefrontDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countText: { color: '#FAF7F2', fontWeight: '800', fontSize: 14 },
  titleText: { color: THEME.pearText, fontSize: 15, fontWeight: '800' },
  metaText: { color: '#4A3615', fontSize: 11, fontWeight: '700', marginTop: 1 },
  ctaIcon: {
    width: 32,
    height: 32,
    borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
