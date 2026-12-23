export type ThemeMode = 'light' | 'dark';

export interface HarvestTheme {
  mode: ThemeMode;
  bg: string;
  ivoryBg: string;
  cardBg: string;
  surfaceMuted: string;
  storefrontDark: string;
  pear: string;
  pearText: string;
  sage: string;
  sageSoft: string;
  sageDeep: string;
  sageLight: string;
  honey: string;
  honeyLight: string;
  honeyBorder: string;
  honeyText: string;
  tomato: string;
  tomatoSoft: string;
  forest: string;
  forestDark: string;
  charcoal: string;
  mutedText: string;
  border: string;
  amberBg: string;
  amberText: string;
  redBg: string;
  redText: string;
  greenBg: string;
  greenText: string;
  softAmberTint: string;
  softAmberAlt: string;
  softSageTint: string;
  deepSage: string;
  amberActiveIcon: string;
  hoverAmber: string;
  trackBg: string;
  progressEmpty: string;
}

export function buildTheme(mode: ThemeMode = 'light'): HarvestTheme {
  const isDark = mode === 'dark';
  return {
    mode,
    bg: isDark ? '#12110E' : '#FAF7F2',
    ivoryBg: isDark ? '#12110E' : '#FAF7F2',
    cardBg: isDark ? '#1C1A16' : '#FFFFFF',
    surfaceMuted: isDark ? '#26231D' : '#F3EFE6',
    storefrontDark: '#1C1914',
    pear: isDark ? '#F2AB3C' : '#E89B2D',
    pearText: '#1E1B16',
    sage: '#7D8F69',
    sageSoft: 'rgba(125, 143, 105, 0.16)',
    sageDeep: isDark ? '#A5B890' : '#3D5A45',
    sageLight: isDark ? 'rgba(125, 143, 105, 0.25)' : '#E8EFE9',
    honey: '#F4D3A1',
    honeyLight: isDark ? 'rgba(244, 211, 161, 0.18)' : 'rgba(244, 211, 161, 0.30)',
    honeyBorder: isDark ? 'rgba(244, 211, 161, 0.35)' : '#E8C589',
    honeyText: isDark ? '#F4D3A1' : '#6F4608',
    tomato: '#C64632',
    tomatoSoft: 'rgba(198, 70, 50, 0.14)',
    forest: isDark ? '#F2AB3C' : '#1E1B16',
    forestDark: '#1C1914',
    charcoal: isDark ? '#F5F2EB' : '#1E1B16',
    mutedText: isDark ? '#A8A296' : '#6F675C',
    border: isDark ? 'rgba(255, 255, 255, 0.10)' : '#EFE7DA',
    amberBg: '#FDF0D5',
    amberText: isDark ? '#F4D3A1' : '#C97A10',
    redBg: 'rgba(198, 70, 50, 0.14)',
    redText: isDark ? '#F28B7B' : '#C64632',
    greenBg: '#E8EFE9',
    greenText: isDark ? '#A5B890' : '#3D5A45',
    softAmberTint: '#FDF0D5',
    softAmberAlt: '#FDF3E3',
    softSageTint: '#E8EFE9',
    deepSage: '#3D5A45',
    amberActiveIcon: '#C97A10',
    hoverAmber: '#F5E6C8',
    trackBg: '#F0E9DC',
    progressEmpty: '#EAE3D7',
  };
}

export const THEME = buildTheme('light');

export const LAYOUT = {
  minTouch: 44,
};

export function formatRupees(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRs(paise: number): string {
  return `Rs ${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBaseQty(millis: number, baseUnit: string): string {
  const val = millis / 1000;
  const text = Number.isInteger(val) ? val.toString() : val.toFixed(2).replace(/\.?0+$/, '');
  return `${text} ${baseUnit}`;
}

export function formatSalesAndBase(
  qty: number,
  salesUnit: string,
  conversionFactorMillis: number,
  baseUnit: string
): string {
  const plural = qty === 1 ? salesUnit : `${salesUnit}s`;
  return `${qty} ${plural} · ${formatBaseQty(qty * conversionFactorMillis, baseUnit)}`;
}
