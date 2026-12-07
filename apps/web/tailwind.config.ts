import type { Config } from 'tailwindcss';

/* Màu thương hiệu Le Collection: xanh rêu đậm #1B434D, vàng đồng #C8932A */
export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: '#1B434D', fg: '#FFFFFF', gold: '#C8932A' },
        border: 'hsl(var(--border))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
      },
      borderRadius: { lg: '0.5rem', md: '0.375rem' },
    },
  },
  plugins: [],
} satisfies Config;
