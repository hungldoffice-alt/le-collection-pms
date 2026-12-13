import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

/**
 * Le Collection PMS · Tropical Boutique Hospitality × Modern SaaS.
 * Mọi màu đi qua biến CSS trong app/globals.css (sáng/tối). Quy chuẩn đầy đủ: docs/DESIGN.md, trang mẫu /styleguide.
 */
export default {
  darkMode: ['class'],
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}', './lib/**/*.{ts,tsx}'],
  theme: {
    container: { center: true, padding: '1.5rem', screens: { '2xl': '1440px' } },
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: { DEFAULT: 'hsl(var(--primary))', hover: 'hsl(var(--primary-hover))', foreground: 'hsl(var(--primary-foreground))' },
        faint: 'hsl(var(--faint))',
        secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
        accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: 'hsl(var(--destructive-foreground))' },
        success: { DEFAULT: 'hsl(var(--success))', foreground: 'hsl(var(--success-foreground))' },
        warning: { DEFAULT: 'hsl(var(--warning))', foreground: 'hsl(var(--warning-foreground))' },
        info: { DEFAULT: 'hsl(var(--info))', foreground: 'hsl(var(--info-foreground))' },
        card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
        popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
        // Bảng màu thương hiệu (tên theo cảnh Phú Quốc)
        lagoon: { 50: '#EEF6F4', 100: '#D5EBE6', 200: '#AAD6CD', 300: '#76BBAE', 400: '#4FA196', 500: '#2E8C86', 600: '#1F6E69', 700: '#17534F', 800: '#123F3D', 900: '#0E2E2D' },
        sand: { 50: '#FBF9F5', 100: '#F4EFE5', 200: '#EDE6D8', 300: '#DED2BC', 400: '#C9B796', 500: '#AE9870' },
        gold: { DEFAULT: '#C8932A', soft: '#F3E6C8' },
        bougainvillea: { DEFAULT: '#B8336A', soft: '#F6DCE7' },
        // Giữ tương thích các màn hình cũ: bg-brand, text-brand-fg, text-brand-gold
        brand: { DEFAULT: 'hsl(var(--primary))', fg: 'hsl(var(--primary-foreground))', gold: '#C8932A', hover: 'var(--color-brand-primary-hover)', soft: 'var(--color-brand-primary-soft)', secondary: 'hsl(var(--brand-secondary))' },
        // Màu phân hệ: lưu trú, nhà hàng, spa (chấm màu, viền trái, biểu tượng menu)
        module: { hotel: 'var(--color-module-hotel)', fnb: 'var(--color-module-fnb)', spa: 'var(--color-module-spa)', hk: 'var(--color-brand-secondary)', 'hotel-soft': 'var(--color-module-hotel-soft)', 'fnb-soft': 'var(--color-module-fnb-soft)', 'spa-soft': 'var(--color-module-spa-soft)', 'hk-soft': 'var(--color-module-hk-soft)' },
        surface: { canvas: 'var(--surface-canvas)', card: 'var(--surface-card)', subtle: 'var(--surface-subtle)', glass: 'var(--surface-glass)' },
        status: { available: 'var(--status-available)', occupied: 'var(--status-occupied)', dirty: 'var(--status-dirty)', error: 'var(--status-error)' },
        // Nhận diện 5 cơ sở: dùng cho chấm màu, viền trái thẻ, chip lọc
        property: { boutique: '#134E4A', garden: '#3F7D3A', lodge: '#8A5A35', jardin: '#B8336A', harmony: '#6E5BA8', p6: '#1D5FA8', p7: '#B0640C', p8: '#0F7A86', p9: '#8E2F52', p10: '#56751A', p11: '#7A3E2C' },
        // Trạng thái phòng (housekeeping, tape chart)
        room: { clean: 'var(--status-available)', dirty: 'var(--status-dirty)', inspected: '#2E8C86', occupied: 'var(--status-occupied)', ooo: 'var(--status-error)', oos: '#78716C' },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'Georgia', 'serif'],
      },
      fontSize: {
        // Thang chữ 1.2 (minor third) cho giao diện vận hành, dày thông tin
        '2xs': ['0.75rem', { lineHeight: '1rem' }],
        // Chuẩn Tropical Boutique Luxury: chữ nhỏ nhất dễ đọc khoảng 13px
        xs: ['0.8125rem', { lineHeight: '1.2rem' }],
        sm: ['0.875rem', { lineHeight: '1.35rem' }],
        base: ['1rem', { lineHeight: '1.6rem' }],
        lg: ['1.2rem', { lineHeight: '1.75rem' }],
        xl: ['1.44rem', { lineHeight: '2rem' }],
        '2xl': ['1.728rem', { lineHeight: '2.25rem' }],
        '3xl': ['2.074rem', { lineHeight: '2.5rem' }],
        '4xl': ['2.488rem', { lineHeight: '2.9rem' }],
      },
      borderRadius: { sm: 'var(--radius-sm)', md: 'calc(var(--radius) - 2px)', lg: 'var(--radius-lg)', xl: 'var(--radius-lg)', '2xl': 'var(--radius-sheet)', sheet: 'var(--radius-sheet)', pill: 'var(--radius-pill)' },
      spacing: { touch: 'var(--touch-target-min)', input: 'var(--input-height)', drawer: 'var(--drawer-width-desktop)' },
      minHeight: { touch: 'var(--touch-target-min)' },
      minWidth: { touch: 'var(--touch-target-min)' },
      boxShadow: {
        // Bóng nghiêng màu lagoon thay vì xám, chỉ dùng cho lớp nổi (popover, dialog, thẻ đang kéo)
        float: '0 1px 2px hsl(176 40% 12% / 0.06), 0 8px 24px -6px hsl(176 40% 12% / 0.18)',
        inset: 'inset 0 0 0 1px hsl(var(--border))',
        card: 'var(--shadow-card)',
        sticky: 'var(--shadow-sticky)',
        sheet: 'var(--shadow-sheet)',
      },
      // Rà giao diện 13/12: chuẩn chuyển động chung. Mọi transition-* mặc định 200 ms theo đường cong "brand" (ra nhanh, dừng êm);
      // tailwindcss-animate lấy cùng giá trị cho animate-in/out. Máy bật giảm chuyển động: globals.css tắt hết.
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)', brand: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      transitionDuration: { DEFAULT: '200ms', 220: '220ms' },
      keyframes: {
        'tide-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
      },
      animation: { 'tide-in': 'tide-in 180ms cubic-bezier(0.22, 1, 0.36, 1)', shimmer: 'shimmer 1.6s ease-in-out infinite' },
    },
  },
  plugins: [animate],
} satisfies Config;
