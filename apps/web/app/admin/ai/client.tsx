'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useConfirm } from '@/components/pms/confirm';
import { NumInput } from '@/components/ui/num-input';
import { ui } from '@/lib/ui';
import { pauseAllAi, saveAiSettings } from '@/app/ai/actions';
import type { AiSettingsRow } from '@/app/ai/types';

export function AiPropertyForm({ row, defaultCap }: { row: AiSettingsRow; defaultCap: number }) {
  const router = useRouter();
  const ask = useConfirm();
  const [f, setF] = useState({ enabled: row.enabled, ocr: row.ocrMode === 'FALLBACK', copilotEnabled: row.copilotEnabled, conciergeEnabled: row.conciergeEnabled, cap: row.customCap ? String(row.dailyTokenCap) : '' });
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const save = async () => {
    if (f.enabled && f.ocr && row.ocrMode !== 'FALLBACK') {
      const ok = await ask({
        action: 'ai.ocr_enable',
        subject: row.name,
        details: [
          'Khi máy không đọc được mã QR (CCCD) hay MRZ (hộ chiếu), lễ tân được gửi ảnh giấy tờ cho nhà cung cấp AI ở nước ngoài để đọc.',
          'Mỗi lần gửi cần khách đồng ý. Ảnh không lưu ở PMS; nhật ký chỉ ghi số giấy tờ đã che. Chọn gói dịch vụ AI không dùng dữ liệu để huấn luyện.',
        ],
      });
      if (!ok) return;
    }
    setMsg('');
    start(async () => {
      const r = await saveAiSettings(row.propertyId, { enabled: f.enabled, ocrMode: f.ocr ? 'FALLBACK' : 'OFF', copilotEnabled: f.copilotEnabled, conciergeEnabled: f.conciergeEnabled, dailyTokenCap: f.cap.trim() === '' ? null : Number(f.cap) });
      setMsg(r.error ?? 'Đã lưu');
      if (!r.error) router.refresh();
    });
  };
  const box = (k: 'enabled' | 'ocr' | 'copilotEnabled' | 'conciergeEnabled', label: string, hint: string, disabled = false) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-1" checked={f[k]} disabled={disabled} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.checked }))} />
      <span><span className="font-medium">{label}</span><span className="block text-xs text-muted-foreground">{hint}</span></span>
    </label>
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {box('enabled', 'Bật AI ở cơ sở này', 'Công tắc chung: tắt là mọi tính năng AI của cơ sở dừng ngay.')}
        {box('ocr', 'Đọc giấy tờ bằng AI', 'Chỉ khi máy không đọc được mã QR / MRZ; cần khách đồng ý; không lưu ảnh.', !f.enabled)}
        {box('copilotEnabled', 'Trợ lý AI điều hành', 'Hỏi đáp số liệu vận hành bằng tiếng Việt (Ctrl+J), chỉ đọc, đúng quyền của từng người. Dành cho quản lý và kế toán được cấp quyền trợ lý AI.', !f.enabled)}
        {box('conciergeEnabled', 'Lễ tân AI trả lời khách', 'AI trả lời khách nhắn chat web (Zalo, WhatsApp khi có khoá): xem phòng trống, giữ phòng 15 phút kèm VietQR, chuyển nhân viên khi cần. Tin khách gửi AI đã che số điện thoại, email.', !f.enabled)}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="block text-xs">
          <span className="block">Giới hạn token mỗi ngày</span>
          <div className="mt-1 w-52"><NumInput className={ui.input} value={f.cap} onChange={(e) => setF((x) => ({ ...x, cap: e.target.value }))} placeholder={`Mặc định ${defaultCap.toLocaleString('vi-VN')}`} /></div>
        </label>
        <button type="button" className={ui.primary} disabled={pending} onClick={save}>Lưu</button>
        {msg && <span role="status" className="text-sm text-muted-foreground">{msg}</span>}
      </div>
    </div>
  );
}

export function PauseAllButton({ count }: { count: number }) {
  const router = useRouter();
  const ask = useConfirm();
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  return (
    <span className="flex items-center gap-2">
      {err && <span role="alert" className="text-sm text-destructive">{err}</span>}
      <GuardButton
        type="button"
        className={ui.danger}
        disabled={pending} blocked={(count === 0 && 'Chưa chọn mục nào.')}
        onClick={async () => {
          if (!(await ask({ action: 'ai.pause_all', subject: `${count} cơ sở đang bật AI`, details: ['Tắt ngay mọi tính năng AI ở các cơ sở anh chị quản lý. Bật lại từng cơ sở sau khi kiểm tra.'] }))) return;
          start(async () => {
            const r = await pauseAllAi();
            if (r.error) setErr(r.error);
            else router.refresh();
          });
        }}
      >
        Tắt AI mọi cơ sở
      </GuardButton>
    </span>
  );
}
