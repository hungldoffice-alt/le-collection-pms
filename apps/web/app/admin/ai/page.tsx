import { AI_FEATURE_LABEL } from '@lc/shared';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import type { AiSettingsList } from '@/app/ai/types';
import { AiPropertyForm, PauseAllButton } from './client';
import { NoAccess } from '@/components/pms/no-access';

const n = (v: number) => v.toLocaleString('vi-VN');

/**
 * Bộ AI (13/12/2026): cài đặt AI theo cơ sở. Khoá nhà cung cấp chỉ đặt trong deploy/.env trên máy chủ, trang này không bao giờ hiện khoá.
 * Mặc định tắt hết. Đọc giấy tờ bằng AI chỉ dùng khi máy không đọc được QR / MRZ (quyết định của chủ), ảnh không lưu.
 */
export default async function AiSettingsPage() {
  let d: AiSettingsList;
  try {
    d = await api<AiSettingsList>('/ai/settings');
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <NoAccess what="cài đặt AI" who="quản lý cơ sở" code="AI.SETTINGS" />;
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được cài đặt AI.'}</Alert>;
  }
  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        title="Trí tuệ nhân tạo (AI)"
        description="Bật tắt từng tính năng AI theo cơ sở, đặt giới hạn token mỗi ngày (giờ Việt Nam). Nhật ký chỉ ghi số token, thời gian và kết quả, không ghi câu hỏi, ảnh hay câu trả lời."
        actions={d.properties.length > 0 ? <PauseAllButton count={d.properties.filter((p) => p.enabled).length} /> : undefined}
      />
      {d.configured ? (
        <Alert variant="info" title={`Nhà cung cấp: ${d.provider}`}>
          Mô hình nhanh {d.models?.fast} (đọc giấy tờ, lễ tân AI), mô hình suy luận {d.models?.reasoning} (trợ lý điều hành). Lỗi tạm thời thì tự chuyển sang mô hình còn lại một lần.
        </Alert>
      ) : (
        <Alert variant="warning" title="AI chưa dùng được">
          {d.problem}. Người quản trị máy chủ đặt AI_PROVIDER, AI_API_KEY (và AI_FAST_MODEL, AI_REASONING_MODEL nếu không dùng Anthropic) trong deploy/.env rồi khởi động lại. Không gửi khoá qua tin nhắn.
        </Alert>
      )}
      {d.properties.length === 0 && <EmptyState title="Tài khoản chưa quản lý cơ sở nào" />}
      {d.properties.map((p) => (
        <section key={p.propertyId} className="rounded-xl border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-medium">{p.name}</h2>
            <span className="text-sm text-muted-foreground">Hôm nay đã dùng {n(p.usedToday)} / {n(p.dailyTokenCap)} token</span>
          </div>
          <AiPropertyForm row={p} defaultCap={d.defaultDailyTokenCap} />
          <div className="overflow-x-auto mt-4"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-1">7 ngày qua</th><th className="text-right">Lần gọi</th><th className="text-right">Lỗi, từ chối, hết hạn mức</th><th className="text-right">Token</th></tr>
            </thead>
            <tbody>
              {p.week.map((w) => (
                <tr key={w.feature} className="border-t border-border">
                  <td className="py-1.5">{AI_FEATURE_LABEL[w.feature]}</td>
                  <td className="text-right tabular-nums">{n(w.calls)}</td>
                  <td className="text-right tabular-nums">{n(w.failed)}</td>
                  <td className="text-right tabular-nums">{n(w.tokens)}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      ))}
    </div>
  );
}
