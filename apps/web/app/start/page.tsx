import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { lessonCount, tracksFor } from '@/lib/getting-started';
import { demoMode } from '@/components/pms/demo-banner';
import { StartLessons } from './lessons';

export const metadata = { title: 'Bắt đầu' };

/** Module "Bắt đầu": bài hướng dẫn theo vị trí (lib/getting-started.ts). */
export default async function StartPage() {
  const me = await api<Me>('/auth/me').catch(() => null);
  const roles = (me?.roles ?? []).map((r) => r.role);
  const tracks = tracksFor(roles);
  const demo = demoMode();
  return (
    <div className="max-w-4xl space-y-5">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Bắt đầu</h1>
        <p className="text-sm text-muted-foreground">
          {lessonCount(tracks)} bài hướng dẫn cho công việc của anh/chị. Mỗi bài có mục tiêu, các bước và nút mở đúng màn hình để làm thử.{' '}
          {demo
            ? 'Đây là bản đào tạo với dữ liệu mẫu: cứ làm thật từng bước, đêm nay dữ liệu tự làm mới.'
            : 'Muốn tập trên dữ liệu mẫu thì dùng bản đào tạo, đừng tập trên dữ liệu thật.'}
        </p>
      </div>
      <StartLessons userKey={me?.id ?? 'anon'} tracks={tracks} demo={demo} />
    </div>
  );
}
