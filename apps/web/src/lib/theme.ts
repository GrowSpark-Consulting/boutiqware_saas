/**
 * The same palette as the tokens in app/globals.css, for the few places that cannot use a class:
 * chart strokes and fills, and badges that carry their colours in inline styles.
 * Keep the two files in step.
 */
export type Tone = 'ink' | 'primary' | 'secondary' | 'accent' | 'success' | 'warning' | 'danger';

export interface ToneColors {
  /** Strong colour: icons, borders on emphasis, chart series. */
  color: string;
  /** Soft surface. */
  bg: string;
  /** Hairline on the soft surface. */
  border: string;
  /** Readable text on the soft surface. */
  text: string;
  /** Small dots and bars. */
  dot: string;
}

export const TONES: Record<Tone, ToneColors> = {
  ink: { color: '#636d80', bg: '#eef1f5', border: '#cbd1db', text: '#384153', dot: '#8892a5' },
  primary: { color: '#2a487d', bg: '#f2f5fb', border: '#c6d2e8', text: '#1f3865', dot: '#4a69a0' },
  secondary: { color: '#4f5aa0', bg: '#f4f5fb', border: '#cdd1ec', text: '#343c6c', dot: '#646eb6' },
  accent: { color: '#217671', bg: '#eff9f8', border: '#aadfd9', text: '#1b4d4a', dot: '#2d8f88' },
  success: { color: '#277a50', bg: '#eff9f3', border: '#b3e2c8', text: '#1c4e37', dot: '#339563' },
  warning: { color: '#aa7616', bg: '#fdf8ec', border: '#f4de9b', text: '#6d4a16', dot: '#cc9420' },
  danger: { color: '#b73636', bg: '#fdf3f3', border: '#f6c8c8', text: '#7b2a2a', dot: '#d14a4a' },
};

/** Chart chrome. */
export const CHART = {
  grid: '#eef1f5',
  axis: '#636d80',
  revenue: '#2a487d',
  expense: '#d14a4a',
  profit: '#339563',
  muted: '#8892a5',
  surface: '#ffffff',
  /**
   * Categorical series for report charts, in this fixed order (never cycled). The brand hues are
   * too muted for chart marks; these brand-tinted steps pass the palette checks on white
   * (lightness band, chroma floor, colour-blind separation, 3:1 contrast). Max three per chart.
   */
  series: ['#3b6fd4', '#e2772e', '#0fa38f'] as const,
  /** Bar track behind a meter or ranked bar. */
  track: '#eef1f5',
};
