import { useState } from 'react';
import { Droplets, Leaf, Package, Sparkles, Wheat } from 'lucide-react';

export const PHOTO_FALLBACKS = {
  pulses:
    'https://images.unsplash.com/photo-1515543904379-3d757afe72e4?auto=format&fit=crop&w=600&q=80',
  rice_miniket:
    'https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&w=600&q=80',
  oil: 'https://images.unsplash.com/photo-1474979266404-7eaacbcd87c5?auto=format&fit=crop&w=600&q=80',
  staples:
    'https://images.unsplash.com/photo-1509440159596-0249088772ff?auto=format&fit=crop&w=600&q=80',
  rice_basmati:
    'https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?auto=format&fit=crop&w=600&q=80',
} as const;

export function resolveProductPhotoKey(
  name: string,
  sku: string,
  categoryName?: string
): keyof typeof PHOTO_FALLBACKS {
  const hay = `${name} ${sku} ${categoryName ?? ''}`.toLowerCase();
  if (hay.includes('basmati') || hay.includes('kamini') || hay.includes('gobindobhog')) {
    return 'rice_basmati';
  }
  if (hay.includes('rice') || hay.includes('miniket') || hay.includes('ratna') || hay.includes('banskati')) {
    return 'rice_miniket';
  }
  if (hay.includes('oil') || hay.includes('mustard') || hay.includes('sunflower') || hay.includes('soybean')) {
    return 'oil';
  }
  if (
    hay.includes('dal') ||
    hay.includes('masoor') ||
    hay.includes('moong') ||
    hay.includes('chana') ||
    hay.includes('toor') ||
    hay.includes('rahar') ||
    hay.includes('pul')
  ) {
    return 'pulses';
  }
  return 'staples';
}

export function CategoryIcon({
  photoKey,
  size = 14,
}: {
  photoKey: keyof typeof PHOTO_FALLBACKS;
  size?: number;
}) {
  if (photoKey === 'pulses') return <Leaf size={size} />;
  if (photoKey === 'rice_basmati') return <Sparkles size={size} />;
  if (photoKey === 'rice_miniket') return <Wheat size={size} />;
  if (photoKey === 'oil') return <Droplets size={size} />;
  return <Package size={size} />;
}

interface ProductPhotoProps {
  name: string;
  sku: string;
  categoryName?: string;
  height?: number;
  width?: number | string;
  borderRadius?: number;
}

export function ProductPhoto({
  name,
  sku,
  categoryName,
  height = 72,
  width = '100%',
  borderRadius = 8,
}: ProductPhotoProps) {
  const [failed, setFailed] = useState(false);
  const photoKey = resolveProductPhotoKey(name, sku, categoryName);
  const src = PHOTO_FALLBACKS[photoKey];

  return (
    <div
      style={{
        width,
        height,
        borderRadius,
        overflow: 'hidden',
        background: '#EFEAE1',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        color: '#8B7355',
      }}
    >
      {!failed ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          onError={() => setFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
          }}
        />
      ) : (
        <CategoryIcon photoKey={photoKey} size={typeof height === 'number' && height <= 36 ? 14 : 22} />
      )}
    </div>
  );
}
