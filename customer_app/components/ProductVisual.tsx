import React, { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { THEME } from '../src/theme';

interface Props {
  imageKey: string;
  imageUrl?: string | null;
  width?: number | string;
  height?: number;
  borderRadius?: number;
}

export const PHOTO_FALLBACKS: Record<string, string> = {
  pulses: 'https://images.unsplash.com/photo-1515543904379-3d757afe72e4?auto=format&fit=crop&w=600&q=80',
  rice_miniket: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=600&q=80',
  oil: 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?auto=format&fit=crop&w=600&q=80',
  staples: 'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=600&q=80',
  rice_basmati: 'https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?auto=format&fit=crop&w=600&q=80',
};

const ICON_MAP: Record<string, keyof typeof Ionicons.glyphMap> = {
  pulses: 'ellipse',
  rice_miniket: 'nutrition',
  oil: 'water',
  staples: 'cube',
  rice_basmati: 'leaf',
};

export function ProductVisual({ imageKey, imageUrl, width = '100%', height = 110, borderRadius = 12 }: Props) {
  const [failed, setFailed] = useState(false);
  const uri = imageUrl || PHOTO_FALLBACKS[imageKey] || PHOTO_FALLBACKS.staples;
  const icon = ICON_MAP[imageKey] || 'cube';

  return (
    <View style={[styles.box, { width: width as any, height, borderRadius }]}>
      {!failed ? (
        <Image
          source={{ uri }}
          style={[styles.img, { borderRadius }]}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <Ionicons name={icon} size={Math.min(height * 0.42, 36)} color={THEME.honeyText} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: THEME.honeyLight,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  img: {
    width: '100%',
    height: '100%',
  },
});
