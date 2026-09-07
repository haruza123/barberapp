import { MD3LightTheme, MD3DarkTheme } from 'react-native-paper';

export type ColorScheme = {
  primary: string;
  primaryDark: string;
  primaryLight: string;
  accent: string;
  accentLight: string;
  accentDark: string;
  background: string;
  surface: string;
  text: string;
  textSecondary: string;
  textLight: string;
  success: string;
  successLight: string;
  error: string;
  errorLight: string;
  warning: string;
  warningLight: string;
  border: string;
  divider: string;
  cardShadow: string;
};

export const LIGHT_COLORS: ColorScheme = {
  primary: '#1A1A1A',
  primaryDark: '#000000',
  primaryLight: '#F0F0F0',
  accent: '#FD541D',
  accentLight: '#FFF0EB',
  accentDark: '#C43D0E',
  background: '#FAFAFA',
  surface: '#FFFFFF',
  text: '#1A1A1A',
  textSecondary: '#666666',
  textLight: '#999999',
  success: '#2D9F5C',
  successLight: '#E6F7ED',
  error: '#D32F2F',
  errorLight: '#FDECEA',
  warning: '#F57C00',
  warningLight: '#FFF3E0',
  border: '#E0E0E0',
  divider: '#F0F0F0',
  cardShadow: '#000000',
};

export const DARK_COLORS: ColorScheme = {
  primary: '#F0F0F0',
  primaryDark: '#FFFFFF',
  primaryLight: '#2A2A2A',
  accent: '#FD541D',
  accentLight: '#3D1A0A',
  accentDark: '#FF7A4D',
  background: '#121212',
  surface: '#1A1A1A',
  text: '#F0F0F0',
  textSecondary: '#999999',
  textLight: '#666666',
  success: '#4CAF50',
  successLight: '#1A2E1A',
  error: '#EF5350',
  errorLight: '#2E1A1A',
  warning: '#FFB74D',
  warningLight: '#2E2A1A',
  border: '#2A2A2A',
  divider: '#222222',
  cardShadow: '#000000',
};

export const COLORS = LIGHT_COLORS;

export const createAppTheme = (isDark: boolean) => {
  const base = isDark ? MD3DarkTheme : MD3LightTheme;
  const colors = isDark ? DARK_COLORS : LIGHT_COLORS;
  return {
    ...base,
    colors: {
      ...base.colors,
      primary: colors.accent,
      secondary: colors.primary,
      background: colors.background,
      surface: colors.surface,
      error: colors.error,
      onPrimary: '#FFFFFF',
      onSecondary: isDark ? '#000000' : '#FFFFFF',
      outline: colors.border,
    },
  };
};

export const appTheme = createAppTheme(false);

export const formatRupiah = (val: number) => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(val);
};
