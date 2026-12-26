# Quy chuẩn giao diện Le Collection PMS

Phong cách: **Tropical Boutique Hospitality meets Modern SaaS**, theo quy chuẩn thương hiệu Le Collection 1.0 (`docs/BRAND_GUIDELINE.md`). Sang và ấm như một khách sạn boutique ở Phú Quốc, nhưng thao tác nhanh, gọn như một phần mềm SaaS hiện đại. Xem trực tiếp tại `/styleguide`.

Nguyên tắc chung:

1. **Dữ liệu trước, trang trí sau.** Màu chỉ dùng để mang thông tin (cơ sở, trạng thái). Không dùng gradient hay hoạ tiết để trang trí trên màn hình làm việc. Ngoại lệ (12/2026): trang khách (/stay, /book, /pay) và trang đăng nhập được dùng nền teal có quầng sáng, khung vòm, kính mờ (xem mục Chuyển động).
2. **Một điểm nhấn.** Dải Teal + Vàng dưới thanh đầu trang là chữ ký của chuỗi. Vàng chỉ xuất hiện tối đa một chỗ trên mỗi màn hình, không làm nền lớn.
3. **Một tay trên điện thoại.** Đọc ở nửa trên, thao tác ở nửa dưới (vùng ngón cái).

## Kỹ thuật

- Next.js 15 App Router, Tailwind 3.4, shadcn/ui (Radix + `class-variance-authority`), icon `lucide-react`.
- Token màu là biến CSS trong `apps/web/app/globals.css` (bộ sáng và bộ tối, xem mục "Giao diện sáng và tối theo giờ Việt Nam"). Tailwind đọc qua `tailwind.config.ts`.
- Component gốc: `apps/web/components/ui/*`. Component nghiệp vụ: `apps/web/components/pms/*`.
- Lớp dùng chung cho form cũ: `lib/ui.ts` (`ui.input`, `ui.primary`, `ui.ghost`, `ui.danger`, `ui.small`). Màn hình mới dùng component.
- Định dạng: `lib/format.ts` (`money`, `dmy`, `dm`, `weekday`). Tiền luôn là số nguyên VND.

## Màu

| Token | Giá trị | Dùng cho |
|---|---|---|
| `primary` (Teal) | #0A4C4B | Nút chính, thanh đầu trang, liên kết |
| `secondary` (Ngà) | #F4EEDF | Nền phụ, cột cuối tuần, vùng nhóm |
| `accent` (teal nhạt) | #E8F1F0 | Hover, mục đang chọn trong menu |
| `gold` (Vàng phẳng) | #C9A24A | VIP, ưu tiên, số lượng trong giỏ. Hiếm, không làm nền lớn. |
| `foreground` (Mực) | #1E2A2A | Chữ nội dung |
| `background` | #FAF7EF (ngà pha trắng) | Nền trang, dịu mắt khi trực đêm |
| `card` | trắng | Thẻ, bảng, hộp thoại |
| `success` / `warning` / `destructive` / `info` | | Trạng thái. Không dùng `red-*`, `emerald-*`, `sky-*`… trực tiếp. |

Bảng màu đầy đủ: `lagoon-50…900` (700 = Teal), `sand-50…500` (200 = Ngà), `gold` / `gold-soft` / `gold-deep`, `ivory`, `ink`, `bougainvillea`.

### Giao diện sáng và tối theo giờ Việt Nam (27/12/2026)

PMS tự đổi giao diện theo giờ Việt Nam (UTC+7, không có giờ mùa hè), **không** theo cài đặt sáng, tối của từng máy: **sáng từ 06:00, tối từ 18:00**. Hai mốc là hằng số `THEME_LIGHT_FROM_MIN`, `THEME_DARK_FROM_MIN` trong `packages/shared/src/theme.ts`; đổi giờ thì sửa ở đó (giao diện, câu ghi trong menu và bài kiểm thử đều đọc từ đây).

- **Cách chạy.** Máy chủ tính theo giờ của máy chủ và gắn sẵn lớp `dark` lên `<html>` khi dựng trang (`app/layout.tsx`), nên trang không chớp sáng rồi mới tối. `components/pms/theme-clock.tsx` giữ cho trang đang mở đổi đúng mốc mà không cần tải lại; nó tính theo độ lệch với giờ máy chủ nên máy đặt sai giờ, sai múi giờ vẫn đổi đúng lúc. Next dựng lại thẻ `meta theme-color` (màu thanh trình duyệt) mỗi lần trang nhận dữ liệu mới từ máy chủ; thành phần này đặt lại thẻ theo chế độ đang hiện, nên đừng tự sửa thẻ đó ở nơi khác.
- **Ghim trên từng máy.** Menu tài khoản có mục "Giao diện trên máy này": Tự động theo giờ (mặc định), Luôn sáng, Luôn tối. Lựa chọn lưu ở cookie `lc_theme` của máy đó, không lưu theo tài khoản.
- **Luôn sáng:** bản in (bộ tối chỉ nằm trong `@media screen`), tờ giấy của bản in xem trên màn hình (`PrintDocument` mang lớp `lc-light`), cửa sổ xem trước bản in, mọi trang gửi khách (`/stay`, `/checkin`, `/survey`, `/upgrade`, `/invoice`, `/pay`, `/book`) và trang ghép loa `/loa`.
- **Bảng màu tối** lấy từ quy chuẩn thương hiệu: nền từ Mực (`background` #111919, `card` #1A2424), chữ Ngà sáng #F2EDE1, màu chính Teal sáng #56BDB2, nhấn Vàng sáng #E2BE6A; logo thanh trên dùng bộ màu logo cho nền tối của quy chuẩn 2.0 (vòng Ngà, cánh Vàng sáng và San hô sáng). Màu cơ sở và màu trạng thái phòng có bản sáng hơn cho nền tối (Xanh rừng #163626 chìm vào nền tối nên thành #6DBE96).

Quy tắc khi viết màn hình:

- **Chỉ dùng token** (`bg-card`, `bg-background`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary text-primary-foreground`, `text-destructive`…). Không viết `bg-white`, `text-white`, `text-black`, mã màu `#…` hay `bg-[#…]` cho bề mặt và chữ của ứng dụng: chúng không đổi theo sáng, tối. Chữ trên nền màu trạng thái dùng cặp `bg-destructive text-destructive-foreground` (tương tự `success`, `warning`, `info`, `primary`).
- Chữ trên **nền đặc màu cơ sở** dùng `text-property-fg` (trắng ở bản sáng, sẫm ở bản tối), có sẵn trong `propertyStyle(id).solid`.
- Thanh kính (thanh trên, thanh đáy, thanh hành động) dùng `bg-card/80 backdrop-blur-md`; lớp phủ sau hộp thoại và sau bảng chọn phân hệ trên điện thoại dùng `bg-white/80 dark:bg-background/80` (bản sáng giữ lớp phủ trắng như trước).
- Vùng phải luôn là "giấy trắng" trong trang tối (bản in xem trên màn hình): thêm lớp `lc-light` lên khung ngoài; mọi token bên trong trở về bộ sáng.
- Ngoại lệ được giữ màu cố định: ảnh mã QR và ô ký tên (nền trắng), lớp phủ trên ảnh và video (đen), mảng Teal thương hiệu ở trang đăng nhập và đầu trang khách.
- Cần khác hẳn giữa hai chế độ thì dùng biến thể `dark:` (ví dụ `dark:bg-muted`). Biến thể này chỉ chạy trên màn hình và không chạy trong vùng `lc-light`.
- Thêm token màu mới: khai cả hai bộ trong `globals.css` (`:root, .lc-light` và `.dark`). `node scripts/check-theme-tokens.mjs` (chạy trong CI) báo lỗi khi thiếu bản tối hoặc khi một cặp chữ và nền không đạt 4,5 : 1.
- Dòng "đang tắt", "ngừng dùng": không làm mờ cả dòng bằng `opacity-*` (chữ rơi xuống dưới 4,5 : 1); dùng `text-muted-foreground` kèm `bg-muted/40` hoặc viền đứt.

### Màu cơ sở

| Cơ sở | Token | Hex |
|---|---|---|
| Le Boutique Hotel Phú Quốc | `property-boutique` | #F2795B (chữ nhỏ #A8442C) |
| Le Garden Resort & Spa Phú Quốc | `property-garden` | #163626 |
| Le Lodge & Glamping Cây Sao | `property-lodge` | #163626 (cùng Garden, phân biệt bằng tên) |
| Le Boutique Villa Jardin | `property-jardin` | #F2795B (chữ nhỏ #A8442C) |
| Le Harmony Spa & Wellness | `property-harmony` | #D9603F |

Dùng qua `propertyStyle(id)` (`dot`, `border`, `soft`, `text`), `<PropertyTag>`, `<PropertyChips>`. Ô "có khách" trên lịch phòng tô màu cơ sở.

**Không in mã cơ sở (`LE_GARDEN`) cho người dùng.** Trong câu, ô bảng, lựa chọn của ô chọn, hộp xác nhận, lời báo: gọi `propertyShort(id, props?)` để ra tên ngắn (Le Garden); có sẵn danh sách cơ sở của trang thì truyền vào để lấy tên ngắn đã khai ở Hệ thống. Câu do máy chủ viết mà người dùng đọc được cũng ghi `shortName || name`. Mã chỉ hiện ở nơi mã là thứ cần xem: Hệ thống → Công ty, cơ sở, thuế (cột Mã) và Nhật ký hệ thống.

### Màu trạng thái phòng

`room-clean`, `room-dirty`, `room-inspected`, `room-occupied`, `room-ooo`, `room-oos`. Dùng `<RoomStatusBadge>`. **Luôn có chữ đi kèm màu**, không để người dùng đoán bằng màu.

Trạng thái đặt phòng, folio, chứng từ: `<StatusBadge status="CHECKED_IN" />`.

## Chữ

- **Montserrat** cho toàn bộ giao diện (`font-sans`, `font-display`): SemiBold 600 tiêu đề, Medium 500 nhãn, Regular 400 nội dung, Bold 700 số điện thoại.
- Quy chuẩn 2.0 chỉ dùng Montserrat (không có phông chữ có chân).
- Bảng màu phụ `accent2-*` (Cát, Biển, Rêu, Hoàng hôn, Đá) chỉ cho biểu đồ nhiều chuỗi và ô thông tin, tối đa 20% bề mặt.
- Thang tỉ lệ 1.2: `2xs` 11, `xs` 12, `sm` 14, `base` 16, `lg` 18, `xl` 20, `2xl` 24, `3xl` 30.
- Số liệu và tiền: `tabular-nums` (hoặc `<Money>`), căn phải trong bảng. Số âm kế toán trong ngoặc: `<Money value accounting />`.
- Tiêu đề trang: `<PageHeader title description actions />`.

## Khoảng cách, bo góc, bóng

- Lưới 4px. Khoảng giữa khối trên trang `space-y-5`/`space-y-6`; trong thẻ `p-4` (điện thoại) và `p-5` (máy tính).
- Bo góc gốc `--radius` = 12px: thẻ `rounded-xl`, nút và ô nhập `rounded-lg`, chip `rounded-full`, bottom sheet `rounded-t-2xl`.
- Bóng: thẻ `shadow-sm`. `shadow-float` (ánh màu mực) chỉ cho lớp nổi: hộp thoại, menu, giỏ món đang dính đáy.

## Component

| Component | File | Ghi chú |
|---|---|---|
| Button | `ui/button.tsx` | `default`, `secondary`, `outline`, `ghost`, `gold`, `destructive`, `link`; cỡ `sm`, `default`, `lg`, `icon`, `touch` (48px) |
| Badge | `ui/badge.tsx` | `success`, `warning`, `destructive`, `info`, `gold`… |
| Card | `ui/card.tsx` | Header, Title, Description, Content, Footer |
| Input, MoneyInput, Textarea, NativeSelect | `ui/input.tsx` | MoneyInput tự chấm phân cách nghìn |
| DateInput, MonthInput | `pms/date-input.tsx`, `pms/month-input.tsx` | Gõ dd/mm/yyyy hoặc bấm nút lịch. Ô đặt bề rộng cố định (`w-32`, `w-36`) không hẹp hơn 9rem, trên màn hình cảm ứng 9,5rem, để hiện trọn ngày (`globals.css`). Trong cột hẹp dùng `w-full`: ô tự ẩn nút lịch khi không đủ chỗ. Ô `w-full` đặt trong nhãn của một hàng `flex flex-wrap` thì đặt bề rộng cho nhãn (`w-36`), nếu không ô chỉ rộng mức tối thiểu 6rem. Trên màn hình cảm ứng nút lịch rộng 44px khi ô từ 160px |
| Field, Label | `ui/label.tsx` | Nhãn + gợi ý + lỗi |
| Table | `ui/table.tsx` | Bọc trong `.scroll-table` để cột đầu dính khi cuộn ngang |
| Tabs, LinkTabs | `ui/tabs.tsx`, `ui/link-tabs.tsx` | LinkTabs giữ tab trên URL |
| Dialog | `ui/dialog.tsx` | Điện thoại: bottom sheet. Máy tính: giữa màn hình |
| DropdownMenu | `ui/dropdown-menu.tsx` | Mục cao 44px trên màn hình cảm ứng (quy tắc `[role^='menuitem']` trong khối `pointer: coarse` của `globals.css`). Khung menu không vượt màn hình: cao hơn chỗ còn trống thì cuộn trong menu, rộng hơn màn hình thì chữ xuống dòng; không đặt `overflow-hidden` hay chiều cao cố định cho khung. Nhóm chọn một dùng `DropdownMenuRadioGroup` + `DropdownMenuRadioItem` (dấu tích bên phải, chọn xong menu vẫn mở) |
| Tooltip, Separator, Skeleton, Alert | `ui/*` | |
| PageHeader, ActionBar, Stat, EmptyState, Money | `pms/layout.tsx` | |
| PropertyTag, PropertyChips | `pms/property.tsx` | |
| RoomStatusBadge, StatusBadge | `pms/status.tsx` | |
| TopNav, BottomNav, PropertyStripe | `pms/app-shell.tsx` | |

## Điện thoại: Adaptive Mobile-First, một tay

- **Thiết kế cho 390px trước**, mở rộng lên `sm` (640), `lg` (1024). Máy tính bảng dọc dùng giao diện điện thoại.
- **Thanh điều hướng đáy** (`BottomNav`, dưới `lg`): Tổng quan, Lịch phòng, Buồng phòng, Nhà hàng, Thêm. "Thêm" mở bottom sheet chứa các mục còn lại. Từ `lg` trở lên dùng `TopNav` trên đầu (7 mục + menu "Thêm").
- **Nút chính ở đáy**: đặt trong `<ActionBar>`, dính ngay trên thanh đáy trên điện thoại, trở về dòng nút thường từ `sm`. `PageHeader.actions` hiện ở mọi cỡ màn hình, trên điện thoại xuống dòng dưới tiêu đề (từ 26/12; trước đó bị ẩn dưới `sm`, 27 trang có nút không bấm được trên điện thoại). Trang đã đặt hành động chính cho điện thoại ở `<ActionBar>`, ở `mobileAction` hoặc ngay trong trang thì thêm `actionsFrom="sm"` để nút không hiện hai lần; có `mobileAction` thì `actions` tự ẩn trên điện thoại.
- **Vùng chạm tối thiểu 44×44px** (Apple HIG; Android 48dp): quy tắc `@media (pointer: coarse)` trong `globals.css` áp cho mọi nút, liên kết dạng nút, ô nhập. Nút hành động một chạm (buồng phòng) dùng `size="touch"` (48px).
- **Link**: link đứng riêng dùng `ui.link` (44px ở mọi thiết bị); link nằm trong một dòng danh sách hay dòng thông tin (mã chứng từ, số điện thoại, tệp đính kèm) dùng `ui.rowLink`, cao 44px trên màn hình cảm ứng và 24px với chuột để dòng không cao thêm trên máy tính. Link giữa câu văn và trong ô bảng để nguyên.
- **Ô nhập chữ 16px** trên cảm ứng để iOS không tự phóng to. Dùng `inputMode="numeric"` cho số tiền, `autoCapitalize="none"` cho tên đăng nhập.
- **Vùng an toàn**: `viewport-fit=cover` + `env(safe-area-inset-bottom)` cho thanh đáy, ActionBar, bottom sheet.
- **Chip lọc cuộn ngang** trên điện thoại (`PropertyChips`), xuống dòng trên máy tính.
- **Bảng rộng** cuộn ngang, cột đầu dính (`.scroll-table`), tràn sát mép màn hình (`-mx-4`).
- **Mọi bảng đều nằm trong khung cuộn ngang** (`<div className="overflow-x-auto">` hoặc `.scroll-table`), kể cả bảng ít cột: lúc chưa có dữ liệu bảng vừa màn hình, có dữ liệu dài thì rộng hơn điện thoại và kéo cả trang rộng theo (thanh trên, thanh đáy, ngăn nhập lệch khỏi màn hình). Khung cuộn tự là khối chứa (`position: relative` trong `globals.css`) để chữ `sr-only` ở cột cuối không thoát khỏi khung. Bản in giao khách không bọc.
- **Lưới không khai số cột** (`grid gap-4 lg:grid-cols-3`): `globals.css` đặt sẵn một cột `minmax(0, 1fr)` cho mọi `.grid` trên màn hình (không tính lưới trong ô bảng, `grid-flow-col`, bản in). Thiếu quy tắc này, cột ngầm định là `auto` và nở theo nội dung không xuống dòng (`truncate`, `whitespace-nowrap`, ô chọn có tên dài): 26/12 trang Sự kiện rộng 796px trên màn hình 390px. Quy tắc có độ ưu tiên 0 nên mọi `grid-cols-*` vẫn thắng. Lưới chỉ thành lưới từ một cỡ màn hình (`sm:grid`) thì phải khai `sm:grid-cols-*` đi kèm.
- **Cột chữ trong bảng rộng**: bảng `w-full` nằm trong khung cuộn chỉ bắt đầu cuộn khi mọi cột đã co hết cỡ, nên trên điện thoại cột chữ dài (tên, diễn giải, lý do) bị bóp còn mỗi dòng một chữ trước khi bảng chịu cuộn. Cột như vậy đặt bề rộng tối thiểu ở tiêu đề, chỉ dưới `lg` để máy tính giữ nguyên: `<th className="max-lg:min-w-[12rem]">` (tên người 9–11rem, tên hàng, diễn giải 11–14rem). Bảng vốn vừa khít ở máy tính bảng (768px) thì dùng `max-md:` để chỉ áp cho điện thoại, nếu không các cột còn lại bị bóp ở 768px. Mã, số chứng từ, khoảng ngày dùng `whitespace-nowrap`. Đo lại sau khi thêm: thêm bề rộng cho cột trống dữ liệu sẽ bóp cột khác.
- **Số trong ô thống kê (`Stat`)** không ngắt giữa chừng: từ 640px, `globals.css` thu cỡ chữ của giá trị theo bề rộng ô khi cụm dài nhất không có khoảng trắng (số tiền, ngày, mã) không vừa một dòng; vừa thì giữ nguyên cỡ `text-2xl`. Component tự đếm ký tự khi giá trị là chuỗi, số hoặc `<Money>` (kể cả bọc trong thẻ); giá trị là component khác thì không đếm được, nên đừng bọc số tiền trong component riêng khi đưa vào `Stat`. Hàng 5–6 ô ở máy tính (ô rộng 125–155px) vẫn nên xuống còn 3 cột dưới `2xl` nếu số thường trên 1 tỷ.
- **Đo tràn ngang trên điện thoại**: so `document.documentElement.scrollWidth` với bề rộng màn hình đã đặt (vd 390). Không so với `innerWidth`, vì trình duyệt điện thoại (kể cả giả lập) nới `innerWidth` theo nội dung bị tràn nên phép so luôn ra 0.
- **Giảm chuyển động** khi máy yêu cầu (`prefers-reduced-motion`). Chuyển động chỉ để trả lời thao tác: mở sheet, mở hộp thoại.
- Trang dài có `padding-bottom` đủ cho thanh đáy + ActionBar (đã cấu hình trong `layout.tsx`).

## Chuyển động (rà giao diện 13/12)

Chuyển động chỉ để trả lời thao tác hoặc cho biết trang đang đổi; không có hiệu ứng trang trí tự chạy.

| Token | Giá trị | Dùng ở |
|---|---|---|
| `transition` mặc định = `duration-fast` | 140 ms (21/12, trước là 200 ms), `cubic-bezier(0.22, 1, 0.36, 1)` (`ease-brand`) | rê chuột, bấm, đổi tab, mở nhóm menu (khoảng chuẩn 120–160 ms) |
| `duration-overlay` / `duration-exit` | 220 ms vào (`ease-brand`) / 160 ms ra (`ease-exit`) | hộp thoại, sheet đáy, ngăn kéo, menu thả (khoảng chuẩn 180–240 ms); bảng thử ở /styleguide mục Chuyển động |
| Nút bấm | `active:scale-[0.985]` | `buttonVariants`, `ui.primary/ghost/danger/small` |
| Chuyển trang | `animate-tide-in`: mờ → rõ, trượt lên 4px, 180 ms | `app/template.tsx` bọc nội dung trang |
| Thanh tiến trình | `.lc-progress` 3px trên cùng | chuyển trang bằng liên kết, mọi server action (đổi cơ sở) |
| Ngăn trượt | `Sheet` trượt từ phải 220 ms (`duration-overlay ease-brand`) | xem nhanh folio, bổ sung giấy tờ khách |
| Hộp thoại | 220 ms; máy tính giữ dịch -50% để hộp không trôi ngang | `Dialog`, Ctrl+K |
| Khung chờ | `Skeleton`: dải sáng màu kem `animate-shimmer` | folio đang tải, ngăn bổ sung giấy tờ |

- `prefers-reduced-motion: reduce`: `globals.css` rút mọi animation, transition về 0,01 ms; `Skeleton` và `template` thêm `motion-reduce:animate-none`.
- Không đặt `will-change: transform` lên khung bao trang: transform giữ lâu làm phần tử `position: fixed` bên trong (thanh thao tác đáy điện thoại) bám theo khung.
- Không dùng thư viện chuyển động riêng; Tailwind + `tailwindcss-animate` là đủ.
- Chỉ chuyển động `transform` và `opacity` (không đổi width/height/top/left). Khi in (`@media print`) mọi animation, transition tắt. Lịch phòng kéo thả giữ cách riêng, không áp token.
- Đo thực tế trên HUNGLD (LCP/INP/CLS qua 4G) và kịch bản thử 10 thao tác: `docs/FIELD_TEST_MOTION_PERF.md`.
- Không đặt `loading.tsx` ở gốc `app/`: Next 14 hiện khung chờ cả khi server action làm mới trang (`revalidatePath`), làm thành phần client trên trang mất trạng thái (folio đang mở bị đóng lại sau khi ghi dịch vụ). Khung chờ đặt trong thành phần client tải dữ liệu.

## Viết chữ trên giao diện

- Tiếng Việt, câu thường (không viết hoa toàn bộ), động từ rõ: "Nhận phòng", "Lưu folio", "Huỷ đặt phòng".
- Một hành động giữ một tên từ đầu đến cuối: nút "Chốt tờ khai" thì thông báo là "Đã chốt tờ khai".
- Lỗi nói rõ chuyện gì xảy ra và cách sửa, không xin lỗi: "Le Lodge chưa chạy Night Audit đến 30/11."
- Màn hình trống là lời mời hành động: "Chưa có lịch hẹn spa hôm nay. Đặt lịch mới hoặc chọn ngày khác."
- Ngày `dd/mm/yyyy`, tiền `1.250.000` (dấu chấm phân cách nghìn), đơn vị VND hoặc ₫ nhất quán trong một màn hình.

## Kiểm tra trước khi mở PR

- Không còn màu Tailwind gốc (`red-*`, `emerald-*`, `sky-*`, `slate-*`…) trong `app/` và `components/`: `grep -rnE "(bg|text|border)-(red|emerald|sky|slate|amber)-[0-9]" apps/web/app apps/web/components`.
- Chụp màn hình iPhone 14 (Playwright `devices['iPhone 14']`) cho màn hình đã sửa: nút chính phải nằm trong nửa dưới màn hình.
- Xem màn hình đã sửa ở **cả hai chế độ** (menu tài khoản → Giao diện trên máy này → Luôn sáng / Luôn tối): không còn mảng nền trắng, chữ sẫm trên nền tối hay hình vẽ chìm vào nền. Không còn màu gõ cứng: `grep -rnE "(bg|text|border|ring)-(white|black)\b|\[#[0-9A-Fa-f]{3,8}\]" apps/web/app apps/web/components` chỉ còn các ngoại lệ đã ghi ở mục Màu.

## Bộ token 2026-12-11

Nguồn chuẩn là khối `:root` trong `apps/web/app/globals.css`. Giá trị hex gốc giữ nguyên tên token (`--color-brand-primary`, `--surface-canvas`, `--status-dirty`…), rồi được ánh xạ sang biến HSL của shadcn:

| Token | Dùng qua Tailwind |
|---|---|
| brand-primary / hover / soft | `bg-primary`, `hover:bg-primary-hover`, `bg-accent` (`bg-brand-soft`) |
| brand-secondary #8A6A1F (vàng trầm) | `bg-brand-secondary`, `text-brand-secondary` |
| module hotel / fnb / spa | `bg-module-hotel`, `text-module-fnb`, `border-module-spa` |
| surface canvas / card / subtle / glass | `bg-background`, `bg-card`, `bg-muted` (`bg-surface-*`) |
| text primary / secondary / muted | `text-foreground`, `text-muted-foreground`, `text-faint` (chỉ chữ cỡ lớn hoặc biểu tượng, độ tương phản thấp) |
| status available / occupied / dirty / error | `success`, `info`, `warning`, `destructive`; `bg-status-*`; màu phòng `room-clean/occupied/dirty/ooo` |
| touch 44px / input 48px / drawer 520px | `h-touch`, `min-h-touch`, `h-input`, `w-drawer` |
| radius sm / md / lg / sheet / pill | `rounded-sm`, `rounded-lg`, `rounded-xl`, `rounded-sheet`, `rounded-pill` |
| shadow card / sticky / sheet | `shadow-card`, `shadow-sticky`, `shadow-sheet` |

Điện thoại và máy tính bảng: ô nhập 48px, nút tối thiểu 44px, chữ 16px.

## Chuẩn Tropical Boutique Luxury 2026–2027 (áp cho mọi phân hệ, cả máy tính và điện thoại)

- **Nền**: canvas `#FAF7EF`, thẻ và form `#FFFFFF` bo 16px (`rounded-lg`/`rounded-xl`), hộp thoại và ngăn kéo bo 24px (`rounded-2xl`/`rounded-t-sheet`), viền `#E3DBC9`.
- **Ô nhập, nút phân đoạn**: nền Ngà `#F4EEDF` (`bg-secondary`); ô nhập chuyển sang nền trắng khi đang gõ.
- **Kính mờ có kiểm soát**: `bg-white/80 backdrop-blur-md border-border` cho thanh trên cùng, thanh phân hệ trên điện thoại, thanh tab dưới cùng và lớp phủ của hộp thoại, ngăn kéo.
- **Màu phân hệ** (mục menu đang chọn, gạch chân thanh phân hệ): Khách sạn `#0A4C4B`, Nhà hàng `#C2410C`, Spa `#4D7C0F`, Buồng phòng và VIP `#B45309`. Nền nhẹ: `bg-module-*-soft`.
- **Kích thước**: nút và ô nhập tối thiểu 44px (`h-11`) ở mọi màn hình, ô nhập 48px trên điện thoại; chữ trong ô nhập 16px (điện thoại), 15px (máy tính). Không thu nhỏ trên máy tính.
- **Chữ**: nhỏ nhất `text-xs` = 13px. Chữ số đều cột (`tnum`) bật sẵn cho toàn trang: tiền VND, số phòng, giờ, điện thoại.
- **Điện thoại**: thanh tab dưới cùng 4 mục theo vai trò + Phân hệ, chừa vùng tai thỏ, thanh vuốt; form và tìm kiếm mở toàn màn hình.
- **Máy tính bảng ngang**: nhà hàng 2 cột (bàn | món), hoá đơn xuống dưới; 3 cột từ màn 1536px.
- **Cài như ứng dụng (PWA)**: `app/manifest.ts`, biểu tượng ở `public/icons`, `public/sw.js` không lưu đệm dữ liệu, chỉ hiện `offline.html` khi mất mạng (cần HTTPS).


## Chuyển động (12/2026)

Lớp CSS trong `app/globals.css`, component trong `components/pms/motion.tsx`. Máy bật "giảm chuyển động" thì tất cả tắt, nội dung hiện ngay.

| Lớp / component | Dùng cho |
|---|---|
| `lc-rise` + `--i` | Phần tử hiện lần lượt khi mở trang (mỗi bậc 70 ms) |
| `<Reveal>` | Khối hiện dần khi cuộn tới |
| `lc-lift` | Thẻ bấm được: nhấc nhẹ khi rê chuột, lún nhẹ khi chạm |
| `<CountUp>` | Số liệu tổng quan chạy lên |
| `<CountdownRing>`, `useCountdown` | Giữ phòng, hạn mã VietQR |
| `<DoneCheck>` | Đã nhận tiền, đã đặt xong |
| `lc-dot is-live` | Trạng thái đang chờ, đang xử lý |
| `lc-aura`, `lc-arch`, `lc-glass`, `lc-glass-light`, `lc-kenburns`, `lc-sheen` | Chỉ trang khách và đăng nhập |
| `lc-qr-frame is-waiting`, `lc-qr-scan` | Thẻ VietQR đang chờ tiền |

Màn hình làm việc của nhân viên chỉ dùng `lc-rise`, `lc-lift`, `CountUp`: không nền hoạ tiết, không hiệu ứng lặp vô hạn.
