import type { Config } from 'tailwindcss';

/**
 * Giao diện website theo bản mẫu đã duyệt (15/12/2026): teal sâu, nền kem, điểm nhấn cam đất,
 * chữ Noto Serif Display / Cormorant cho tiêu đề, Montserrat cho nội dung.
 * Đổi màu thương hiệu ở đây là đủ: mọi khối dùng các tên màu này.
 */
export default {
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        tealBrand: '#134E4A',
        tealDark: '#0D3835',
        creamBg: '#F8F7F4',
        creamDark: '#EFECE6',
        bisque: '#C27849',
        bisqueHover: '#A86237',
        ink: '#1E293B',
      },
      fontFamily: {
        sans: ['Montserrat', 'var(--font-cjk-sans, sans-serif)', 'sans-serif'],
        serif: ['"Cormorant Garamond"', 'var(--font-cjk-serif, serif)', 'serif'],
        display: ['"Noto Serif Display"', '"Cormorant Garamond"', 'var(--font-cjk-serif, serif)', 'serif'],
      },
      keyframes: { kenBurns: { '0%,100%': { transform: 'scale(1)' }, '50%': { transform: 'scale(1.06)' } } },
      animation: { 'ken-burns': 'kenBurns 24s ease-in-out infinite' },
    },
  },
  plugins: [],
} satisfies Config;
