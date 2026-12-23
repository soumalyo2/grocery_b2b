import React from 'react';
import { Image, View } from 'react-native';

interface BrandLogoProps {
  size?: number;
}

export function BrandLogo({ size = 34 }: BrandLogoProps) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: 'rgba(255, 255, 255, 0.2)',
        backgroundColor: '#5B7F67',
      }}
    >
      <Image
        source={require('../../assets/mi_logo.png')}
        style={{ width: '100%', height: '100%' }}
        resizeMode="cover"
      />
    </View>
  );
}
