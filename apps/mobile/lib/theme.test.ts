import { darkTheme, layout, rcaColors, rcaDarkColors, theme, toneColor } from './theme';

/**
 * Guards the brand contract: the mobile theme must keep deriving from the
 * shared design tokens, and every semantic tone used by status badges must
 * resolve to a colour.
 */
describe('theme', () => {
  it('derives the Paper theme from the RCA palette', () => {
    expect(theme.colors.primary).toBe(rcaColors.primary);
    expect(theme.colors.background).toBe(rcaColors.background);
    expect(theme.roundness).toBeGreaterThan(0);
  });

  it('exposes every semantic tone with a colour value', () => {
    const tones: Array<keyof typeof toneColor> = [
      'default',
      'success',
      'warning',
      'danger',
      'info',
    ];
    for (const tone of tones) {
      expect(typeof toneColor[tone]).toBe('string');
      expect(toneColor[tone]).toMatch(/^#/);
    }
  });

  it('keeps the shared spacing scale intact', () => {
    expect(layout.pagePadding).toBe(16);
    expect(layout.spacing[4]).toBe(16);
    expect(layout.touchTarget).toBeGreaterThanOrEqual(44);
  });

  it('provides a Jarvis-darkness palette that mirrors the light one', () => {
    // Same keys, dark surfaces, and `white` stays pure white for text
    // placed on brand colours.
    expect(Object.keys(rcaDarkColors).sort()).toEqual(Object.keys(rcaColors).sort());
    expect(rcaDarkColors.background).not.toBe(rcaColors.background);
    expect(rcaDarkColors.surface).not.toBe(rcaColors.surface);
    expect(rcaDarkColors.text).not.toBe(rcaColors.text);
    expect(rcaDarkColors.white).toBe('#FFFFFF');
    for (const value of Object.values(rcaDarkColors)) {
      expect(value).toMatch(/^#[0-9A-F]{6}$/i);
    }
  });

  it('derives the dark Paper theme from the dark palette', () => {
    expect(darkTheme.colors.primary).toBe(rcaDarkColors.primary);
    expect(darkTheme.colors.background).toBe(rcaDarkColors.background);
    expect(darkTheme.colors.surface).toBe(rcaDarkColors.surface);
    expect(darkTheme.colors.onSurface).toBe(rcaDarkColors.text);
    expect(darkTheme.dark).toBe(true);
    expect(theme.dark).toBe(false);
  });
});
