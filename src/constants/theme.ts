import { MD3LightTheme, MD3DarkTheme } from 'react-native-paper';
import AsyncStorage from '@react-native-async-storage/async-storage';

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
  borderSubtle: string;
  divider: string;
  fill: string;
  fillStrong: string;
  successInk: string;
  warningInk: string;
  numberInk: string;
  cardShadow: string;
  backdrop: string;
  accentOnAccent: string;
  gold: string;
  goldLight: string;
  goldDark: string;
  barberRed: string;
  barberBlue: string;
};

export const LIGHT_COLORS: ColorScheme = {
  primary: '#18181B',
  primaryDark: '#09090B',
  primaryLight: '#F4F4F5',
  accent: '#C59B27',
  accentLight: '#FBF6EB',
  accentDark: '#997517',
  background: '#F8F7F4',
  surface: '#FFFFFF',
  text: '#18181B',
  textSecondary: '#52525B',
  textLight: '#71717A',
  success: '#16A34A',
  successLight: '#DCFCE7',
  error: '#DC2626',
  errorLight: '#FEE2E2',
  warning: '#D97706',
  warningLight: '#FEF3C7',
  border: '#E4E1D8',
  borderSubtle: '#EDEAE4',
  divider: '#E4E1D8',
  fill: '#F3F0EA',
  fillStrong: '#E9E5DC',
  successInk: '#15803D',
  warningInk: '#B45309',
  numberInk: '#18181B',
  cardShadow: '#18181B',
  backdrop: 'rgba(24,24,27,0.55)',
  accentOnAccent: '#3D2F05',
  gold: '#C59B27',
  goldLight: '#FBF6EB',
  goldDark: '#997517',
  barberRed: '#BE123C',
  barberBlue: '#1D4ED8',
};

export const DARK_COLORS: ColorScheme = {
  primary: '#F4F4F5',
  primaryDark: '#FFFFFF',
  primaryLight: '#27272A',
  accent: '#E5B842',
  accentLight: '#2E240D',
  accentDark: '#F7D77E',
  background: '#121214',
  surface: '#18181B',
  text: '#F4F4F5',
  textSecondary: '#A1A1AA',
  textLight: '#71717A',
  success: '#22C55E',
  successLight: '#14331E',
  error: '#EF4444',
  errorLight: '#351616',
  warning: '#F59E0B',
  warningLight: '#36240E',
  border: '#27272A',
  borderSubtle: '#222225',
  divider: '#27272A',
  fill: '#202024',
  fillStrong: '#27272A',
  successInk: '#4ADE80',
  warningInk: '#FBBF24',
  numberInk: '#E4E4E7',
  cardShadow: '#000000',
  backdrop: 'rgba(0,0,0,0.7)',
  accentOnAccent: '#1A1404',
  gold: '#E5B842',
  goldLight: '#2E240D',
  goldDark: '#F7D77E',
  barberRed: '#F43F5E',
  barberBlue: '#3B82F6',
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

// ─── Multi-Currency & Internationalization (i18n) System ───
export type CurrencyCode = 'IDR' | 'USD' | 'MYR' | 'SGD' | 'EUR' | 'AUD' | 'SAR' | 'GBP';
export type AppLanguage = 'id' | 'en';

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  name: string;
  flag: string;
  locale: string;
  dialCode: string;
  fractionDigits: number;
  QuickDenominations: number[];
}

export const CURRENCIES: Record<CurrencyCode, CurrencyConfig> = {
  IDR: {
    code: 'IDR',
    symbol: 'Rp',
    name: 'Rupiah (Indonesia)',
    flag: '🇮🇩',
    locale: 'id-ID',
    dialCode: '62',
    fractionDigits: 0,
    QuickDenominations: [50000, 100000, 150000, 200000, 250000, 500000],
  },
  MYR: {
    code: 'MYR',
    symbol: 'RM',
    name: 'Ringgit (Malaysia)',
    flag: '🇲🇾',
    locale: 'ms-MY',
    dialCode: '60',
    fractionDigits: 2,
    QuickDenominations: [10, 20, 50, 100, 150, 200],
  },
  SGD: {
    code: 'SGD',
    symbol: 'S$',
    name: 'Dollar (Singapore)',
    flag: '🇸🇬',
    locale: 'en-SG',
    dialCode: '65',
    fractionDigits: 2,
    QuickDenominations: [10, 20, 50, 100, 150, 200],
  },
  USD: {
    code: 'USD',
    symbol: '$',
    name: 'US Dollar (Global)',
    flag: '🇺🇸',
    locale: 'en-US',
    dialCode: '1',
    fractionDigits: 2,
    QuickDenominations: [10, 20, 50, 100, 150, 200],
  },
  AUD: {
    code: 'AUD',
    symbol: 'A$',
    name: 'Australian Dollar',
    flag: '🇦🇺',
    locale: 'en-AU',
    dialCode: '61',
    fractionDigits: 2,
    QuickDenominations: [10, 20, 50, 100, 150, 200],
  },
  EUR: {
    code: 'EUR',
    symbol: '€',
    name: 'Euro (Europe)',
    flag: '🇪🇺',
    locale: 'de-DE',
    dialCode: '49',
    fractionDigits: 2,
    QuickDenominations: [10, 20, 50, 100, 150, 200],
  },
  SAR: {
    code: 'SAR',
    symbol: 'SAR',
    name: 'Riyal (Saudi Arabia)',
    flag: '🇸🇦',
    locale: 'en-SA',
    dialCode: '966',
    fractionDigits: 2,
    QuickDenominations: [20, 50, 100, 200, 300, 500],
  },
  GBP: {
    code: 'GBP',
    symbol: '£',
    name: 'Pound (UK)',
    flag: '🇬🇧',
    locale: 'en-GB',
    dialCode: '44',
    fractionDigits: 2,
    QuickDenominations: [10, 20, 50, 100, 150, 200],
  },
};

const LOCALE_STORAGE_KEY = '@barberease_locale_settings_v1';

let currentCurrency: CurrencyCode = 'IDR';
let currentLanguage: AppLanguage = 'id';
const localeListeners = new Set<() => void>();

export const initLocaleSettings = async () => {
  try {
    const raw = await AsyncStorage.getItem(LOCALE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.currency && CURRENCIES[parsed.currency as CurrencyCode]) {
        currentCurrency = parsed.currency;
      }
      if (parsed.language === 'id' || parsed.language === 'en') {
        currentLanguage = parsed.language;
      }
      localeListeners.forEach((cb) => cb());
    }
  } catch {
    // fallback to IDR / id
  }
};

// Trigger initialization immediately
initLocaleSettings();

export const getAppCurrency = (): CurrencyConfig => CURRENCIES[currentCurrency] || CURRENCIES.IDR;
export const getAppLanguage = (): AppLanguage => currentLanguage;

export const setAppLocale = async (currency: CurrencyCode, language: AppLanguage) => {
  currentCurrency = currency;
  currentLanguage = language;
  localeListeners.forEach((cb) => cb());
  try {
    await AsyncStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify({ currency, language }));
  } catch {
    // ignore storage write error
  }
};

export const subscribeLocaleChange = (cb: () => void) => {
  localeListeners.add(cb);
  return () => {
    localeListeners.delete(cb);
  };
};

export const tr = (idText: string, enText: string): string => {
  return currentLanguage === 'en' ? enText : idText;
};

export const formatPhoneIntl = (rawPhone: string): string => {
  const clean = rawPhone.replace(/[^0-9]/g, '');
  if (!clean) return '';
  const dial = getAppCurrency().dialCode;
  if (clean.startsWith('0')) {
    return dial + clean.slice(1);
  }
  // If already starts with a valid dial code or long international format, keep it
  const allDials = Object.values(CURRENCIES).map((c) => c.dialCode);
  if (allDials.some((d) => clean.startsWith(d) && clean.length >= 9)) {
    return clean;
  }
  return dial + clean;
};

export const formatRupiah = (val: number) => {
  const cfg = getAppCurrency();
  const safeVal = Number.isFinite(val) ? val : 0;
  try {
    return new Intl.NumberFormat(cfg.locale, {
      style: 'currency',
      currency: cfg.code,
      minimumFractionDigits: cfg.fractionDigits,
      maximumFractionDigits: cfg.fractionDigits,
    }).format(safeVal);
  } catch {
    return `${cfg.symbol} ${safeVal.toLocaleString()}`;
  }
};

