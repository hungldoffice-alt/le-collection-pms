'use client';
import { useFormState, useFormStatus } from 'react-dom';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { loginAction } from './actions';

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" disabled={pending} className="w-full">{pending ? 'Đang đăng nhập…' : 'Đăng nhập'}</Button>;
}

export default function LoginPage() {
  const [state, action] = useFormState(loginAction, undefined);
  const sp = useSearchParams();
  return (
    <div className="mx-auto mt-16 max-w-sm space-y-6 rounded-xl border border-border p-6">
      <div className="space-y-1 text-center">
        <h1 className="text-2xl font-semibold">Đăng nhập</h1>
        <p className="text-sm text-muted-foreground">Le Collection PMS</p>
      </div>
      {sp.get('expired') && <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-800">Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.</p>}
      <form action={action} className="space-y-4">
        <input type="hidden" name="next" value={sp.get('next') ?? '/'} />
        <label className="block space-y-1 text-sm">
          <span>Tên đăng nhập</span>
          <input name="username" autoComplete="username" required className="w-full rounded-md border border-border px-3 py-2" />
        </label>
        <label className="block space-y-1 text-sm">
          <span>Mật khẩu</span>
          <input name="password" type="password" autoComplete="current-password" required className="w-full rounded-md border border-border px-3 py-2" />
        </label>
        {state?.error && <p className="text-sm text-red-700">{state.error}</p>}
        <Submit />
      </form>
    </div>
  );
}
