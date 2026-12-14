'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { Track } from '@/lib/getting-started';
import { cn } from '@/lib/utils';

/** Danh sách bài theo nhóm; "đã học" lưu trên trình duyệt (localStorage) theo từng tài khoản. */
export function StartLessons({ userKey, tracks, demo }: { userKey: string; tracks: Track[]; demo: boolean }) {
  const key = `lc-start-done:${userKey}`;
  const [done, setDone] = useState<string[]>([]);
  useEffect(() => {
    try {
      setDone(JSON.parse(window.localStorage.getItem(key) ?? '[]'));
    } catch {
      setDone([]);
    }
  }, [key]);
  const toggle = (code: string) => {
    const next = done.includes(code) ? done.filter((c) => c !== code) : [...done, code];
    setDone(next);
    window.localStorage.setItem(key, JSON.stringify(next));
  };
  return (
    <div className="space-y-4">
      {tracks.map((t) => {
        const n = t.lessons.filter((l) => done.includes(l.code)).length;
        return (
          <Card key={t.id}>
            <CardHeader>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{t.title}</CardTitle>
                <Badge variant={n === t.lessons.length ? 'success' : 'secondary'}>{n}/{t.lessons.length} bài</Badge>
                {demo && t.demo && <span className="text-xs text-muted-foreground">Tài khoản tập: <span className="font-mono">{t.demo}</span></span>}
              </div>
            </CardHeader>
            <CardContent>
              <ol className="divide-y divide-border">
                {t.lessons.map((l) => {
                  const ok = done.includes(l.code);
                  return (
                    <li key={l.code} id={l.code} className="flex scroll-mt-24 gap-3 py-3 target:rounded-md target:bg-primary/5">
                      <button type="button" onClick={() => toggle(l.code)} aria-pressed={ok} aria-label={ok ? `Bỏ đánh dấu bài ${l.code}` : `Đánh dấu đã học bài ${l.code}`} className={cn('mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-full border text-xs font-semibold', ok ? 'border-success bg-success text-white' : 'text-muted-foreground hover:bg-muted')}>
                        {ok ? <Check className="size-4" /> : l.code}
                      </button>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className={cn('font-medium', ok && 'text-muted-foreground')}>{l.title}</p>
                        <p className="text-sm text-muted-foreground">{l.goal}</p>
                        <ol className="list-decimal space-y-0.5 pl-5 text-sm">
                          {l.steps.map((s, i) => <li key={i}>{s}</li>)}
                        </ol>
                        {l.href && <Link href={l.href} className="inline-block pt-1 text-sm font-medium text-primary underline-offset-4 hover:underline">Mở màn hình để làm thử</Link>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
