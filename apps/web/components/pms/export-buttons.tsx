import { Download, FileSpreadsheet } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const withFormat = (href: string, format: 'xlsx' | 'csv') => `${href}${href.includes('?') ? '&' : '?'}format=${format}`;

/**
 * Nút tải file CHUẨN cho mọi module: "Tải Excel" (file có tiêu đề công ty/cơ sở, ngày dd/mm/yyyy, số #,##0)
 * và, khi file dùng để nhập phần mềm khác (MISA, HTKK, ngân hàng, khai báo lưu trú), nút CSV ghi rõ mục đích.
 */
export function ExportButtons({ href, csv, csvLabel = 'CSV', excel = true, className }: { href: string; csv?: boolean; csvLabel?: string; excel?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex flex-wrap items-center gap-2 print:hidden', className)}>
      {excel && (
        <a className={buttonVariants({ variant: 'outline', size: 'sm' })} href={withFormat(href, 'xlsx')}>
          <FileSpreadsheet /> Tải Excel
        </a>
      )}
      {csv && (
        <a className={buttonVariants({ variant: 'ghost', size: 'sm' })} href={excel ? withFormat(href, 'csv') : href} title="File CSV để nhập phần mềm khác">
          <Download /> {csvLabel}
        </a>
      )}
    </span>
  );
}

