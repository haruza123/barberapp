import { Platform, TextStyle } from 'react-native';

export const FONTS = {
  sans: Platform.select({
    web: '"Plus Jakarta Sans", system-ui, sans-serif',
    default: 'PlusJakartaSans_400Regular',
  }),
  sansMedium: Platform.select({
    web: '"Plus Jakarta Sans", system-ui, sans-serif',
    default: 'PlusJakartaSans_500Medium',
  }),
  sansSemiBold: Platform.select({
    web: '"Plus Jakarta Sans", system-ui, sans-serif',
    default: 'PlusJakartaSans_600SemiBold',
  }),
  sansBold: Platform.select({
    web: '"Plus Jakarta Sans", system-ui, sans-serif',
    default: 'PlusJakartaSans_700Bold',
  }),
  sansExtraBold: Platform.select({
    web: '"Plus Jakarta Sans", system-ui, sans-serif',
    default: 'PlusJakartaSans_800ExtraBold',
  }),
  mono: Platform.select({
    web: '"IBM Plex Mono", monospace',
    default: 'IBMPlexMono_400Regular',
  }),
  monoMedium: Platform.select({
    web: '"IBM Plex Mono", monospace',
    default: 'IBMPlexMono_500Medium',
  }),
  monoSemiBold: Platform.select({
    web: '"IBM Plex Mono", monospace',
    default: 'IBMPlexMono_600SemiBold',
  }),
} as const;

export const TYPE: Record<string, TextStyle> = {
  display: {
    fontFamily: FONTS.monoSemiBold,
    fontSize: 32,
    fontWeight: '600',
    letterSpacing: -0.64,
  },
  h1: {
    fontFamily: FONTS.sansExtraBold,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.48,
  },
  h2: {
    fontFamily: FONTS.sansExtraBold,
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.44,
  },
  h3: {
    fontFamily: FONTS.sansExtraBold,
    fontSize: 19,
    fontWeight: '800',
    letterSpacing: -0.19,
  },
  h4: {
    fontFamily: FONTS.sansExtraBold,
    fontSize: 17,
    fontWeight: '800',
  },
  title: {
    fontFamily: FONTS.sansBold,
    fontSize: 16,
    fontWeight: '700',
  },
  cardTitle: {
    fontFamily: FONTS.sansBold,
    fontSize: 15,
    fontWeight: '700',
  },
  body: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 14,
    fontWeight: '600',
  },
  bodyMuted: {
    fontFamily: FONTS.sansMedium,
    fontSize: 13,
    fontWeight: '500',
  },
  label: {
    fontFamily: FONTS.sansMedium,
    fontSize: 12,
    fontWeight: '500',
  },
  labelSemiBold: {
    fontFamily: FONTS.sansSemiBold,
    fontSize: 12,
    fontWeight: '600',
  },
  labelXs: {
    fontFamily: FONTS.sansBold,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  overline: {
    fontFamily: FONTS.sansBold,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1.08,
    textTransform: 'uppercase',
  },
  monoSm: {
    fontFamily: FONTS.monoMedium,
    fontSize: 12,
    fontWeight: '500',
  },
  monoXs: {
    fontFamily: FONTS.monoMedium,
    fontSize: 11,
    fontWeight: '500',
  },
  monoBody: {
    fontFamily: FONTS.monoSemiBold,
    fontSize: 14,
    fontWeight: '600',
  },
  monoTitle: {
    fontFamily: FONTS.monoSemiBold,
    fontSize: 16,
    fontWeight: '600',
  },
};
