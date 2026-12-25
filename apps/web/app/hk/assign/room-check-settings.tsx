'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { HK_PRECLEAN_MODE_LABEL, HK_PRECLEAN_MODES, HK_VIDEO_RETENTION_MAX_DAYS, HK_VIDEO_RETENTION_MIN_DAYS, type HkPrecleanMode } from '@lc/shared';
import type { HkRoomCheckSettings } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { saveRoomCheckSettings } from '../actions';

const HINT: Record<HkPrecleanMode, string> = {
  OFF: 'Ẩn nút Kiểm tra phòng. Báo lỗi phòng bằng ảnh vẫn dùng được.',
  OPTIONAL: 'Buồng phòng tự chọn chụp, quay khi cần (đồ khách để quên, hư hỏng).',
  REQUIRED: 'Phòng khách vừa trả phải chụp ảnh / quay video kiểm tra rồi mới bấm Bắt đầu dọn. Phòng khách ở tiếp không bắt buộc.',
};

/** 13/12/2026: kiểm tra phòng trước khi dọn và số ngày giữ video (quyền HK.ROOMCHECK.CONFIG) */
export function RoomCheckSettings({ s, canEdit }: { s: HkRoomCheckSettings; canEdit: boolean }) {
  const [mode, setMode] = useState<HkPrecleanMode>(s.precleanMode);
  const [days, setDays] = useState(String(s.videoRetentionDays));
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const n = Number(days);
  const bad = !Number.isInteger(n) || n < HK_VIDEO_RETENTION_MIN_DAYS || n > HK_VIDEO_RETENTION_MAX_DAYS;
  const save = () =>
    start(async () => {
      setMsg('');
      const r = await saveRoomCheckSettings(s.propertyId, mode, n);
      setMsg(r.error ?? 'Đã lưu');
    });
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Ảnh, video kiểm tra phòng</summary>
      <div className="mt-3 space-y-3 text-sm">
        <fieldset className="space-y-2">
          <legend className="mb-1">Kiểm tra trước khi dọn</legend>
          {HK_PRECLEAN_MODES.map((m) => (
            <label key={m} className={cn('flex cursor-pointer items-start gap-2 rounded-lg border p-3', mode === m && 'border-primary ring-1 ring-primary')}>
              <input type="radio" name="preclean" className="mt-1" disabled={!canEdit} checked={mode === m} onChange={() => setMode(m)} />
              <span>
                <span className="block font-medium">{HK_PRECLEAN_MODE_LABEL[m]}</span>
                <span className="block text-muted-foreground">{HINT[m]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="block space-y-1">
          <span className="block">Giữ video (ngày)</span>
          <input inputMode="numeric" disabled={!canEdit} className={cn(ui.input, 'w-28')} value={days} onChange={(e) => setDays(e.target.value.replace(/\D/g, ''))} />
          <span className="block text-muted-foreground">Video tự xoá sau số ngày này, trừ video của lỗi phòng còn đang sửa. Ảnh giữ lại (ảnh cũ được nén).</span>
        </label>
        {canEdit && (
          <div className="flex items-center gap-3">
            <GuardButton type="button" disabled={pending} missing={[!!bad]} onClick={save} className={ui.primary}>Lưu cài đặt</GuardButton>
            {bad && <span className="text-destructive">Từ {HK_VIDEO_RETENTION_MIN_DAYS} đến {HK_VIDEO_RETENTION_MAX_DAYS} ngày</span>}
            {msg && <span role="status" className="text-muted-foreground">{msg}</span>}
          </div>
        )}
      </div>
    </details>
  );
}
