import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';
import breakpoints from './src/design/breakpoints.json' with { type: 'json' };

const designMedia = {
  postcssPlugin: 'prompt-kit-design-media',
  AtRule: {
    media(rule) {
      const match = /^\(--(from|below)-([a-z]+)\)$/.exec(rule.params);
      if (!match) return;

      const [, direction, name] = match;
      const width = breakpoints[name];
      if (!width) throw rule.error(`Unknown design breakpoint: ${name}`);
      rule.params = direction === 'from'
        ? `(min-width: ${width}px)`
        : `(width < ${width}px)`;
    },
  },
};

export default { plugins: [designMedia, tailwindcss(), autoprefixer()] };
