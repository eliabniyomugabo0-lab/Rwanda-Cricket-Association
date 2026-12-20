/**
 * RCA design tokens — single source of brand truth (spec §13, §16).
 *
 * Web consumes `./tokens.css` (CSS custom properties → Tailwind theme).
 * Mobile reads this TypeScript object so both platforms share one palette.
 */

export const colors = {
  /* Brand — deep navy (primary) */
  navy: {
    50: '#F2F6FD',
    100: '#E3ECF9',
    200: '#C3D5F0',
    300: '#8FB3E3',
    400: '#5A8AD1',
    500: '#3568B8',
    600: '#27549B',
    700: '#1E4179',
    800: '#16305C',
    900: '#0F2140',
    950: '#0A1628',
  },

  /* Brand — cricket green (secondary) */
  green: {
    50: '#F0F9F3',
    100: '#DCF1E3',
    200: '#BAE2C9',
    300: '#8BCBA6',
    400: '#57AE7E',
    500: '#339460',
    600: '#24784C',
    700: '#1D603E',
    800: '#194D33',
    900: '#143F2B',
    950: '#0B2418',
  },

  /* Accents — controlled blue and amber */
  blue: {
    50: '#EFF6FF',
    100: '#DBEAFE',
    200: '#BFDBFE',
    300: '#93C5FD',
    400: '#60A5FA',
    500: '#3B82F6',
    600: '#2563EB',
    700: '#1D4ED8',
    800: '#1E40AF',
    900: '#1E3A8A',
  },
  amber: {
    50: '#FFFBEB',
    100: '#FEF3C7',
    200: '#FDE68A',
    300: '#FCD34D',
    400: '#FBBF24',
    500: '#F59E0B',
    600: '#D97706',
    700: '#B45309',
    800: '#92400E',
    900: '#78350F',
  },

  /* Neutrals — white and subtle grey backgrounds */
  grey: {
    0: '#FFFFFF',
    50: '#F8FAFC',
    100: '#F1F5F9',
    200: '#E2E8F0',
    300: '#CBD5E1',
    400: '#94A3B8',
    500: '#64748B',
    600: '#475569',
    700: '#334155',
    800: '#1E293B',
    900: '#0F172A',
    950: '#020617',
  },

  /* Semantic status colours */
  success: { fg: '#166534', bg: '#DCFCE7', border: '#86EFAC' },
  warning: { fg: '#92400E', bg: '#FEF3C7', border: '#FCD34D' },
  danger: { fg: '#991B1B', bg: '#FEE2E2', border: '#FCA5A5' },
  info: { fg: '#1E40AF', bg: '#DBEAFE', border: '#93C5FD' },
} as const;

export const typography = {
  fontFamily: {
    sans: [
      'Inter',
      'ui-sans-serif',
      'system-ui',
      '-apple-system',
      'Segoe UI',
      'Roboto',
      'Helvetica Neue',
      'Arial',
      'sans-serif',
    ],
    mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
  },
  fontSize: {
    xs: 12,
    sm: 14,
    base: 16,
    lg: 18,
    xl: 20,
    '2xl': 24,
    '3xl': 30,
    '4xl': 36,
    '5xl': 48,
  },
  lineHeight: {
    tight: 1.2,
    snug: 1.35,
    normal: 1.5,
    relaxed: 1.65,
  },
  fontWeight: {
    regular: 400,
    medium: 500,
    semibold: 600,
    bold: 700,
  },
} as const;

/** 4pt spacing scale. */
export const spacing = {
  0: 0,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
  20: 80,
  24: 96,
} as const;

export const radius = {
  none: 0,
  sm: 4,
  md: 6,
  lg: 8,
  xl: 12,
  '2xl': 16,
  full: 999,
} as const;

export const shadows = {
  sm: '0 1px 2px 0 rgb(15 33 64 / 0.05)',
  md: '0 4px 12px -2px rgb(15 33 64 / 0.10)',
  lg: '0 12px 24px -6px rgb(15 33 64 / 0.14)',
  xl: '0 20px 40px -12px rgb(15 33 64 / 0.20)',
} as const;

export const zIndex = {
  dropdown: 1000,
  sticky: 1100,
  overlay: 1200,
  modal: 1300,
  toast: 1400,
} as const;

/** Motion — kept restrained for an enterprise tool. */
export const motion = {
  duration: { fast: 120, normal: 200, slow: 320 },
  easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
} as const;

export const breakpoints = {
  sm: 640,
  md: 768,
  lg: 1024,
  xl: 1280,
  '2xl': 1536,
} as const;

export const designTokens = {
  colors,
  typography,
  spacing,
  radius,
  shadows,
  zIndex,
  motion,
  breakpoints,
} as const;

export type DesignTokens = typeof designTokens;
