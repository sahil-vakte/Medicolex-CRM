import type { Config } from 'tailwindcss';
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eff5fa', 100: '#dce7f1', 200: '#b9cce0', 300: '#8eaac8', 400: '#6485ac', 500: '#43658e', 600: '#2b4b72', 700: '#1c385b', 800: '#122c4c', 900: '#0B1F3A', 950: '#07162a' },
        accent: { 50: '#e9faf8', 100: '#c9f3ef', 500: '#00C2B8', 600: '#007A74', 700: '#00645f' },
        coral: { 50: '#fff1ee', 100: '#ffe0da', 500: '#FF6B5A', 600: '#C93A2B' },
        canvas: '#F3F6F8',
      },
      fontFamily: { sans: ['Manrope', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
} satisfies Config;
