import React from 'react';
import { View, StyleSheet } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useAppTheme } from '../context/ThemeContext';

interface IconTileProps {
  icon: string;
  size?: number;
  tileSize?: number;
  radius?: number;
  color?: string;
  bg?: string;
}

export interface VibrantPalette {
  fg: string;
  bgLight: string;
  bgDark: string;
}

const PALETTES: Record<string, VibrantPalette> = {
  orange: { fg: '#F97316', bgLight: '#FFF0E5', bgDark: 'rgba(249,115,22,0.18)' },
  blue:   { fg: '#2563EB', bgLight: '#E8F0FE', bgDark: 'rgba(37,99,235,0.20)' },
  emerald:{ fg: '#10B981', bgLight: '#E6F9F1', bgDark: 'rgba(16,185,129,0.18)' },
  violet: { fg: '#8B5CF6', bgLight: '#F3EEFF', bgDark: 'rgba(139,92,246,0.20)' },
  rose:   { fg: '#F43F5E', bgLight: '#FFE9EE', bgDark: 'rgba(244,63,94,0.18)' },
  amber:  { fg: '#D97706', bgLight: '#FEF3C7', bgDark: 'rgba(217,119,6,0.20)' },
  cyan:   { fg: '#0891B2', bgLight: '#E0F7FA', bgDark: 'rgba(8,145,178,0.20)' },
  indigo: { fg: '#4F46E5', bgLight: '#EEF2FF', bgDark: 'rgba(79,70,229,0.20)' },
  teal:   { fg: '#0D9488', bgLight: '#E6FFFA', bgDark: 'rgba(13,148,136,0.20)' },
};

const ICON_COLOR_MAP: Record<string, keyof typeof PALETTES> = {
  // Services & Products
  'content-cut': 'amber',
  'scissors-cutting': 'amber',
  'package-variant-closed': 'teal',
  'package-variant': 'teal',
  'view-grid-plus-outline': 'indigo',
  'tag-outline': 'indigo',
  'label-multiple-outline': 'amber',
  // Customers & CRM
  'account-circle-outline': 'blue',
  'account-group-outline': 'blue',
  'account-heart-outline': 'rose',
  'crown-outline': 'amber',
  // Finance & Reports
  'wallet-outline': 'rose',
  'cash-minus': 'rose',
  'cash': 'emerald',
  'cash-multiple': 'emerald',
  'cash-register': 'teal',
  'point-of-sale': 'orange',
  'chart-bar': 'blue',
  'chart-line': 'blue',
  'trending-up': 'emerald',
  'receipt-text-outline': 'indigo',
  'receipt-text-check-outline': 'emerald',
  'printer-outline': 'cyan',
  // SDM & Attendance
  'badge-account-outline': 'cyan',
  'fingerprint': 'teal',
  'qrcode-scan': 'indigo',
  'qrcode': 'indigo',
  'camera-outline': 'blue',
  // Queue & Booking
  'calendar-month-outline': 'violet',
  'calendar-check-outline': 'emerald',
  'human-queue': 'amber',
  'clock-outline': 'amber',
  // Security & Outlet
  'shield-check-outline': 'emerald',
  'clipboard-text-clock-outline': 'amber',
  'storefront-outline': 'orange',
  'whatsapp': 'emerald',
};

const PALETTE_KEYS = Object.keys(PALETTES) as (keyof typeof PALETTES)[];

export const getVibrantIconColors = (icon: string, isDark: boolean): { fg: string; bg: string } => {
  const mappedKey = ICON_COLOR_MAP[icon];
  let palette: VibrantPalette;
  if (mappedKey && PALETTES[mappedKey]) {
    palette = PALETTES[mappedKey];
  } else {
    // Deterministic hash fallback so every icon gets a lively Android color
    let hash = 0;
    for (let i = 0; i < icon.length; i++) {
      hash = (hash * 31 + icon.charCodeAt(i)) % PALETTE_KEYS.length;
    }
    palette = PALETTES[PALETTE_KEYS[Math.abs(hash)]];
  }
  return {
    fg: palette.fg,
    bg: isDark ? palette.bgDark : palette.bgLight,
  };
};

export const IconTile: React.FC<IconTileProps> = ({
  icon,
  size = 22,
  tileSize = 44,
  radius = 14,
  color,
  bg,
}) => {
  const { isDark } = useAppTheme();
  const vibrant = getVibrantIconColors(icon, isDark);

  return (
    <View
      style={[
        styles.tile,
        {
          width: tileSize,
          height: tileSize,
          borderRadius: radius,
          backgroundColor: bg || vibrant.bg,
        },
      ]}
    >
      <MaterialCommunityIcons name={icon as any} size={size} color={color || vibrant.fg} />
    </View>
  );
};

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
