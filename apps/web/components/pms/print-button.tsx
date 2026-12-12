'use client';
import { Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';

/** Nút In chuẩn cho mọi bản in (ẩn khi in). */
export function PrintButton({ label = 'In' }: { label?: string }) {
  return (
    <Button variant="outline" onClick={() => window.print()} className="print:hidden" data-print="hide">
      <Printer /> {label}
    </Button>
  );
}
