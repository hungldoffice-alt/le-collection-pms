/**
 * Rà giao diện 13/12: nội dung trang hiện mờ dần và trượt lên 4px trong 180 ms mỗi lần chuyển trang hoặc đổi cơ sở.
 * Chỉ dùng opacity và transform (GPU). Không đặt will-change: transform giữ lâu làm phần tử position: fixed bên trong
 * (thanh thao tác đáy màn hình điện thoại) bám theo khung này. Máy bật giảm chuyển động: không chạy.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="animate-tide-in motion-reduce:animate-none">{children}</div>;
}
