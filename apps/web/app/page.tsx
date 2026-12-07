import Link from 'next/link';
import { type Property } from '@/lib/api';
import { api } from '@/lib/server-api';

export default async function Home() {
  let props: Property[] = [];
  let err = '';
  try {
    props = await api<Property[]>('/properties');
  } catch (e) {
    err = (e as Error).message;
  }
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold">Toàn chuỗi</h1>
      {err && <p className="text-red-700">Không kết nối được API: {err}</p>}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {props.map((p) => (
          <Link key={p.id} href={`/tape-chart?property=${p.id}`} className="rounded-lg border border-border p-4 hover:bg-muted">
            <div className="text-xs text-muted-foreground">{p.id}</div>
            <div className="font-medium">{p.name}</div>
            <div className="mt-1 text-sm text-muted-foreground">Ngày kinh doanh {p.businessDate.slice(0, 10)}</div>
          </Link>
        ))}
      </div>
    </div>
  );
}
