import breakpoints from './src/design/breakpoints.json' with { type: 'json' };

const spacing = Object.fromEntries(
  [[0, 0], [0.5, '025'], [1, '050'], [1.5, '075'], [2, '100'], [3, 150], [4, 200],
    [5, 250], [6, 300], [8, 400], [10, 500], [12, 600], [16, 800], [20, 1000]]
    .map(([key, token]) => [key, token ? `var(--space-${token})` : '0']),
);

const typography = (size, leading) => [`var(--type-${size})`, `var(--leading-${leading})`];

const sizes = Object.fromEntries([12, 14, 16, 32, 44, 64].map(size => [size / 4, `var(--size-${size})`]));

const palette = {
  canvas: 'bg', surface: 'surface', 'surface-hover': 'surface-hover', input: 'surface-2',
  body: 'text', strong: 'text-strong', muted: 'text-muted', faint: 'text-faint',
  ink: 'ink', accent: 'primary', 'accent-hover': 'primary-hover',
  line: 'border', 'line-strong': 'border-strong', 'line-control': 'border-control', scrim: 'scrim',
  overlay: 'overlay-hover', danger: 'danger', warning: 'warning', success: 'success',
};

const colors = Object.fromEntries(Object.entries(palette).map(([name, token]) => [
  name,
  `color-mix(in srgb, var(--${token}) calc(<alpha-value> * 100%), transparent)`,
]));

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}', './scripts/prerender-prompts.mjs'],
  theme: {
    screens: Object.fromEntries(Object.entries(breakpoints).map(([name, width]) => [name, `${width}px`])),
    spacing,
    colors: { ...colors, transparent: 'transparent', current: 'currentColor' },
    fontFamily: Object.fromEntries(['sans', 'display', 'mono'].map(name => [name, `var(--font-${name})`])),
    fontSize: {
      '2xs': typography('caption', 'label'), xs: typography('label', 'label'),
      sm: typography('body', 'body'), base: typography('body-large', 'body'),
      lg: typography('heading-xs', 'heading'), xl: typography('heading-sm', 'heading'),
      '2xl': typography('heading-md', 'heading'), '3xl': typography('heading-xl', 'tight'),
      '4xl': typography('display', 'tight'),
    },
    fontWeight: Object.fromEntries(
      [['normal', 'regular'], ['medium', 'medium'], ['semibold', 'semibold'], ['bold', 'bold'], ['extrabold', 'heavy']]
        .map(([name, token]) => [name, `var(--weight-${token})`]),
    ),
    lineHeight: Object.fromEntries(
      [['tight', 'tight'], ['snug', 'heading'], ['normal', 'body'], ['relaxed', 'reading']]
        .map(([name, token]) => [name, `var(--leading-${token})`]),
    ),
    borderRadius: {
      none: '0', sm: 'var(--radius-xs)', DEFAULT: 'var(--radius-sm)', md: 'var(--radius-sm)',
      lg: 'var(--radius-md)', xl: 'var(--radius-lg)', full: 'var(--radius-full)',
    },
    boxShadow: {
      none: 'none', sm: 'var(--elevation-raised)', lg: 'var(--elevation-overlay)', '2xl': 'var(--elevation-dialog)',
    },
    maxWidth: {
      none: 'none', full: '100%', reading: 'var(--layout-reading)',
      narrow: 'var(--layout-narrow)', wide: 'var(--layout-wide)',
    },
    minWidth: { 0: '0', full: '100%', 11: 'var(--control-touch)' },
    minHeight: { 0: '0', full: '100%', 11: 'var(--control-touch)' },
    extend: {
      width: sizes,
      height: { ...sizes, workspace: 'calc(100dvh - var(--header-height))' },
    },
  },
  plugins: [],
};
