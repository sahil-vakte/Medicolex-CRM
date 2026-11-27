import type { Config } from 'tailwindcss';
export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { 50: '#eef6f8', 100: '#d5e9ee', 200: '#acd3dd', 300: '#7bb7c7', 400: '#4a97ac', 500: '#2f7b91', 600: '#24637a', 700: '#1f5164', 800: '#1d4454', 900: '#1b3947' },
        accent: { 500: '#c8963e', 600: '#a97a2d' },
      },
    },
  },
  plugins: [],
} satisfies Config;
