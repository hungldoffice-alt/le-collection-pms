import type { Config } from 'tailwindcss';
import animate from 'tailwindcss-animate';

/**
 * Le Collection PMS · Tropical Boutique Hospitality × Modern SaaS.
 * Mọi màu đi qua biến CSS trong app/globals.css (sáng/tối). Quy chuẩn đầy đủ: docs/DESIGN.md, trang mẫu /styleguide.
 */
/** Màu đổi theo sáng, tối: biến CSS giữ ba kênh R G B (globals.css) để lớp có độ trong suốt như bg-room-ooo/20 vẫn chạy */
const ch = (name: string) => `rgb(var(${name}) / <alpha-value>)`;

export default {
  // Biến thể dark: đi cùng bộ token tối trong globals.css: chỉ trên màn hình (bản in luôn sáng) và không áp trong vùng giấy .lc-light
  darkMode: ['variant', '@media screen { &:is(.dark *):not(:is(.lc-light, .lc-light *)) }'],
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
        // Thang màu cũ giữ tên cho các màn hình đang dùng, đổi giá trị theo quy chuẩn 1.0: lagoon-700 = Teal #0A4C4B, sand-200 = Ngà #F4EEDF
        lagoon: { 50: '#EEF5F4', 100: '#D9EAE8', 200: '#B0D3D0', 300: '#7DB5B1', 400: '#4E9793', 500: '#2E7A77', 600: '#1A605E', 700: '#0A4C4B', 800: '#083B3A', 900: '#062B2A' },
        sand: { 50: '#FCFAF5', 100: '#F9F5EC', 200: '#F4EEDF', 300: '#E6DCC4', 400: '#CDBE9C', 500: '#A99A74' },
        // Quy chuẩn 1.0: Vàng phẳng #C9A24A (nhấn, không làm chữ nhỏ trên nền sáng), Ngà #F4EEDF, Mực #1E2A2A
        gold: { DEFAULT: '#C9A24A', soft: ch('--gold-soft'), deep: ch('--gold-deep') },
        ivory: '#F4EEDF',
        ink: '#1E2A2A',
        bougainvillea: { DEFAULT: '#B8336A', soft: '#F6DCE7' },
        // Giữ tương thích các màn hình cũ: bg-brand, text-brand-fg, text-brand-gold
        brand: { DEFAULT: 'hsl(var(--primary))', fg: 'hsl(var(--primary-foreground))', gold: '#C9A24A', hover: 'var(--color-brand-primary-hover)', soft: 'var(--color-brand-primary-soft)', secondary: 'hsl(var(--brand-secondary))' },
        // Màu phân hệ: lưu trú, nhà hàng, spa (chấm màu, viền trái, biểu tượng menu)
        module: { hotel: 'var(--color-module-hotel)', fnb: 'var(--color-module-fnb)', spa: 'var(--color-module-spa)', hk: 'var(--color-module-hk)', 'fnb-base': 'var(--color-module-fnb-base)', 'spa-base': 'var(--color-module-spa-base)', 'hk-base': 'var(--color-module-hk-base)', 'hotel-soft': 'var(--color-module-hotel-soft)', 'fnb-soft': 'var(--color-module-fnb-soft)', 'spa-soft': 'var(--color-module-spa-soft)', 'hk-soft': 'var(--color-module-hk-soft)' },
        surface: { canvas: 'var(--surface-canvas)', card: 'var(--surface-card)', subtle: 'var(--surface-subtle)', glass: 'var(--surface-glass)' },
        status: { available: 'var(--status-available)', occupied: 'var(--status-occupied)', dirty: 'var(--status-dirty)', error: 'var(--status-error)' },
        // Nhận diện cơ sở theo quy chuẩn 1.0 (giữ nguyên ở 2.0): Garden + Lodge Xanh rừng #163626 (phân biệt bằng tên), Boutique + Villa Jardin San hô #F2795B,
        // Harmony San hô nhấn #D9603F. Chữ nhỏ màu san hô dùng San hô trầm #A8442C (coral-deep). Dùng cho chấm màu, viền trái thẻ, chip lọc
        property: {
          boutique: ch('--property-boutique'), garden: ch('--property-garden'), lodge: ch('--property-lodge'), jardin: ch('--property-jardin'), 'jardin-text': ch('--property-jardin-text'),
          'jardin-soft': ch('--property-jardin-soft'), harmony: ch('--property-harmony'), 'coral-deep': ch('--property-coral-deep'),
          p6: ch('--property-p6'), p7: ch('--property-p7'), p8: ch('--property-p8'), p9: ch('--property-p9'), p10: ch('--property-p10'), p11: ch('--property-p11'),
          // Chữ đặt trên nền đặc màu cơ sở: trắng ở giao diện sáng, sẫm ở giao diện tối (nền đặc lúc đó là bản màu đã nâng sáng)
          fg: ch('--property-fg'),
        },
        // Bảng màu phụ quy chuẩn 2.0 (biểu đồ, ô thông tin, tối đa 20% bề mặt): Cát, Biển, Rêu, Hoàng hôn, Đá
        accent2: { sand: '#E8DCC6', sea: '#4F8F8C', moss: '#6F7F4E', sunset: '#E59A62', stone: '#8C8578' },
        // Trạng thái phòng (housekeeping, tape chart). Giá trị ở globals.css (--room-*, bản sáng trùng --status-*), bản tối sáng hơn để đọc được trên nền tối
        room: { clean: ch('--room-clean'), dirty: ch('--room-dirty'), inspected: ch('--room-inspected'), occupied: ch('--room-occupied'), ooo: ch('--room-ooo'), oos: ch('--room-oos') },
      },
      fontFamily: {
        // Montserrat (chữ chính, đã chốt); chữ Hàn rơi về Noto Sans KR nếu máy có
        sans: ['var(--font-sans)', 'Montserrat', 'Arial', '"Noto Sans KR"', 'system-ui', 'sans-serif'],
        display: ['var(--font-sans)', 'Montserrat', 'Arial', '"Noto Sans KR"', 'sans-serif'],
      },
      fontSize: {
        // Thang chữ 1.2 (minor third) cho giao diện vận hành, dày thông tin
        '2xs': ['0.8125rem', { lineHeight: '1.125rem' }], // 13px: cỡ chữ nhỏ nhất (rà giao diện 26/12, C11; trước là 12px)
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
      // Chuẩn chuyển động (21/12, xem /styleguide mục Chuyển động): hover, bấm, đổi tab 120–160 ms (DEFAULT = fast = 140 ms);
      // hộp thoại, sheet, menu thả 180–240 ms (overlay = 220 ms vào, exit = 160 ms ra). Đường cong "brand" ra nhanh, dừng êm.
      // tailwindcss-animate lấy cùng giá trị cho animate-in/out. Máy bật giảm chuyển động hoặc khi in: globals.css tắt hết.
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)', brand: 'cubic-bezier(0.22, 1, 0.36, 1)', exit: 'cubic-bezier(0.4, 0, 1, 1)' },
      transitionDuration: { DEFAULT: '140ms', fast: '140ms', overlay: '220ms', exit: '160ms', 220: '220ms' },
      keyframes: {
        'tide-in': { from: { opacity: '0', transform: 'translateY(4px)' }, to: { opacity: '1', transform: 'translateY(0)' } },
        shimmer: { '0%': { backgroundPosition: '-200% 0' }, '100%': { backgroundPosition: '200% 0' } },
      },
      animation: { 'tide-in': 'tide-in 180ms cubic-bezier(0.22, 1, 0.36, 1)', shimmer: 'shimmer 1.6s ease-in-out infinite' },
    },
  },
  plugins: [animate],
} satisfies Config;
