import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { DuplicateCluster } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { REASON_LABEL, dmy } from '../ui';

/** Rà soát hồ sơ nghi trùng toàn chuỗi. Mở hồ sơ muốn giữ lại (thường là hồ sơ ở nhiều nhất) để gộp các hồ sơ còn lại. */
export default async function DuplicatesPage() {
  const groups = await api<DuplicateCluster[]>('/guests/duplicates').catch(() => null);
  return (
    <div className="space-y-4">
      <Link href="/guests" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Khách hàng</Link>
      <PageHeader title="Hồ sơ trùng" description="Mở hồ sơ muốn giữ lại rồi gộp các hồ sơ còn lại vào. Hồ sơ đầu mỗi nhóm có nhiều lần ở nhất." />
      {!groups ? <p className="text-destructive">Không tải được dữ liệu.</p> : groups.length === 0 ? <EmptyState title="Không có hồ sơ nghi trùng" /> : (
        <ul className="space-y-3">
          {groups.map((gr) => (
            <li key={gr.guests.map((g) => g.id).join()} className="rounded-xl border bg-card p-3">
              <div className="mb-2 text-xs text-warning">{gr.reasons.map((r) => REASON_LABEL[r]).join(', ')}</div>
              <ul className="divide-y">
                {gr.guests.map((g, i) => (
                  <li key={g.id}>
                    <Link href={`/guests/${g.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm hover:text-primary">
                      <span><span className="font-medium">{g.fullName}</span>{i === 0 && <span className="ml-2 text-xs text-success">nên giữ</span>}<span className="block text-xs text-muted-foreground">{[g.nationality, g.phone, g.email].filter(Boolean).join(', ') || 'Không có liên hệ'}</span></span>
                      <span className="text-xs tabular-nums text-muted-foreground">{g.stays} lần ở{g.lastStay ? `, lần cuối ${dmy(g.lastStay)}` : ''}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
