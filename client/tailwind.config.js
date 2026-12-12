/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        serif: ['"Newsreader"', 'Georgia', 'serif'],
        sans: ['"Inter"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        paper: {
          bg: '#F6F3EC',
          dot: '#DDD6C7',
          ink: '#26231F',
          muted: '#787166',
        },
      },
      boxShadow: {
        wisp: '0 2px 6px rgba(38, 35, 31, 0.06), 0 10px 24px -10px rgba(38, 35, 31, 0.12)',
        'wisp-hover':
          '0 8px 20px rgba(38, 35, 31, 0.10), 0 18px 36px -12px rgba(38, 35, 31, 0.16)',
      },
    },
  },
  plugins: [],
};
