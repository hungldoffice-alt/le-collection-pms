import type { Config } from 'tailwindcss';

/**
 * Giao diện website theo bản mẫu đã duyệt (15/12/2026): teal sâu, nền kem, điểm nhấn cam đất,
 * chữ Montserrat cho cả tiêu đề và nội dung (quy chuẩn thương hiệu 2.0, chốt 21/12/2026: bỏ Cormorant Garamond).
 * Lớp font-serif / font-display giữ tên cũ để không phải sửa từng khối, nay đều là Montserrat.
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
        bisque: '#9C5229', // rà UX 21/12: #C27849 chỉ 3,45 : 1 với chữ trắng; #9C5229 đạt 5,7 : 1
        bisqueLight: '#E8B08A', // chữ cam đất trên nền teal (5 : 1)
        bisqueHover: '#823F1C',
        ink: '#1E293B',
      },
      fontFamily: {
        sans: ['Montserrat', 'var(--font-cjk-sans, sans-serif)', 'sans-serif'],
        serif: ['Montserrat', 'var(--font-cjk-sans, sans-serif)', 'sans-serif'],
        display: ['Montserrat', 'var(--font-cjk-sans, sans-serif)', 'sans-serif'],
      },
      keyframes: { kenBurns: { '0%,100%': { transform: 'scale(1)' }, '50%': { transform: 'scale(1.06)' } } },
      animation: { 'ken-burns': 'kenBurns 24s ease-in-out infinite' },
    },
  },
  plugins: [],
} satisfies Config;
