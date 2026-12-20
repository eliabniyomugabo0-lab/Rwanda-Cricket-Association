import { colors, spacing, radius, typography, shadows } from '@rca/design-tokens';
import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

/**
 * React Native Paper theme derived from the shared design tokens so the
 * mobile app carries the same brand identity as the web dashboard
 * (spec §16 — one design system across platforms).
 */

export const rcaColors = {
  primary: colors.navy[800],
  primaryDark: colors.navy[900],
  secondary: colors.green[600],
  background: colors.grey[0],
  surface: colors.grey[0],
  surfaceVariant: colors.grey[50],
  muted: colors.grey[100],
  border: colors.grey[200],
  text: colors.grey[900],
  textMuted: colors.grey[500],
  danger: colors.danger.fg,
  dangerBg: colors.danger.bg,
  warning: colors.warning.fg,
  warningBg: colors.warning.bg,
  success: colors.success.fg,
  successBg: colors.success.bg,
  info: colors.info.fg,
  infoBg: colors.info.bg,
  white: '#FFFFFF',
};

export const theme: MD3Theme = {
  ...MD3LightTheme,
  colors: {
    ...MD3LightTheme.colors,
    primary: rcaColors.primary,
    secondary: rcaColors.secondary,
    background: rcaColors.background,
    surface: rcaColors.surface,
    surfaceVariant: rcaColors.surfaceVariant,
    onSurface: rcaColors.text,
    onSurfaceVariant: rcaColors.textMuted,
    outline: rcaColors.border,
    error: rcaColors.danger,
    elevation: { ...MD3LightTheme.colors.elevation, level0: 'transparent' },
  },
  roundness: radius.md,
};

/** User-selectable appearance; `system` follows the device setting. */
export type ThemeMode = 'light' | 'dark' | 'system';

/**
 * Shared shape of both palettes. Declared explicitly (not
 * `typeof rcaColors`) because the light palette's inferred type has
 * literal string types per key, which the dark values would violate.
 */
export interface RcaColors {
  primary: string;
  primaryDark: string;
  secondary: string;
  background: string;
  surface: string;
  surfaceVariant: string;
  muted: string;
  border: string;
  text: string;
  textMuted: string;
  danger: string;
  dangerBg: string;
  warning: string;
  warningBg: string;
  success: string;
  successBg: string;
  info: string;
  infoBg: string;
  white: string;
}

/**
 * "Jarvis darkness" — the dark counterpart of `rcaColors`, mirroring the
 * web `.dark` tokens in `@rca/design-tokens/css`: near-black navy surfaces
 * with an electric cyan accent. `white` intentionally stays pure white —
 * it is used for text/icons *on* brand colours (header tint, logo,
 * destructive button label); card/input surfaces use `surface` instead.
 */
export const rcaDarkColors: RcaColors = {
  primary: '#38BDF8',
  primaryDark: '#03070F',
  secondary: '#34C77B',
  background: '#050B14',
  surface: '#0A1424',
  surfaceVariant: '#0E1C33',
  muted: '#101F38',
  border: '#1C3455',
  text: '#E6F1FF',
  textMuted: '#8AA3C2',
  danger: '#F87171',
  dangerBg: '#3B0A0A',
  warning: '#FBBF24',
  warningBg: '#3A2503',
  success: '#4ADE80',
  successBg: '#052E16',
  info: '#7DD3FC',
  infoBg: '#082F49',
  white: '#FFFFFF',
};

export const darkTheme: MD3Theme = {
  ...MD3DarkTheme,
  colors: {
    ...MD3DarkTheme.colors,
    primary: rcaDarkColors.primary,
    secondary: rcaDarkColors.secondary,
    background: rcaDarkColors.background,
    surface: rcaDarkColors.surface,
    surfaceVariant: rcaDarkColors.surfaceVariant,
    onSurface: rcaDarkColors.text,
    onSurfaceVariant: rcaDarkColors.textMuted,
    outline: rcaDarkColors.border,
    error: rcaDarkColors.danger,
    elevation: { ...MD3DarkTheme.colors.elevation, level0: 'transparent' },
  },
  roundness: radius.md,
};

export const layout = {
  spacing,
  radius,
  typography,
  shadows,
  /** Horizontal page padding used by every screen. */
  pagePadding: spacing[4],
  /** Minimum touch target height (accessibility). */
  touchTarget: 44,
};

/** Badge colour lookup keyed by semantic tone. */
export const toneColor = {
  default: rcaColors.primary,
  success: rcaColors.successBg,
  warning: rcaColors.warningBg,
  danger: rcaColors.dangerBg,
  info: rcaColors.infoBg,
} as const;

export type Tone = keyof typeof toneColor;
