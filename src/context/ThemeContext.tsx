import React, { createContext, useContext, useState, useEffect, useMemo, useCallback } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  LIGHT_COLORS,
  DARK_COLORS,
  ColorScheme,
  createAppTheme,
  CurrencyCode,
  AppLanguage,
  CurrencyConfig,
  CURRENCIES,
  getAppCurrency,
  getAppLanguage,
  setAppLocale,
  subscribeLocaleChange,
} from '../constants/theme';

type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeContextType {
  colors: ColorScheme;
  isDark: boolean;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
  paperTheme: ReturnType<typeof createAppTheme>;
  currency: CurrencyConfig;
  language: AppLanguage;
  setLocale: (currency: CurrencyCode, language: AppLanguage) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextType>({
  colors: LIGHT_COLORS,
  isDark: false,
  mode: 'light',
  setMode: () => {},
  paperTheme: createAppTheme(false),
  currency: CURRENCIES.IDR,
  language: 'id',
  setLocale: async () => {},
});

const THEME_KEY = '@barberease_theme';

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const systemScheme = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('light');
  const [loaded, setLoaded] = useState(false);
  const [localeTick, setLocaleTick] = useState(0);

  useEffect(() => {
    AsyncStorage.getItem(THEME_KEY).then(val => {
      if (val === 'light' || val === 'dark' || val === 'system') {
        setModeState(val);
      }
      setLoaded(true);
    });
    const unsub = subscribeLocaleChange(() => {
      setLocaleTick((t) => t + 1);
    });
    return unsub;
  }, []);

  const setMode = useCallback((newMode: ThemeMode) => {
    setModeState(newMode);
    AsyncStorage.setItem(THEME_KEY, newMode);
  }, []);

  const setLocale = useCallback(async (curr: CurrencyCode, lang: AppLanguage) => {
    await setAppLocale(curr, lang);
  }, []);

  const isDark = useMemo(() => {
    if (mode === 'system') return systemScheme === 'dark';
    return mode === 'dark';
  }, [mode, systemScheme]);

  const colors = isDark ? DARK_COLORS : LIGHT_COLORS;
  const paperTheme = useMemo(() => createAppTheme(isDark), [isDark]);
  const currency = useMemo(() => getAppCurrency(), [localeTick]);
  const language = useMemo(() => getAppLanguage(), [localeTick]);

  const value = useMemo(
    () => ({ colors, isDark, mode, setMode, paperTheme, currency, language, setLocale }),
    [colors, isDark, mode, setMode, paperTheme, currency, language, setLocale]
  );

  if (!loaded) return null;

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useAppTheme = () => useContext(ThemeContext);
