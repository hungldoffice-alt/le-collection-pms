'use client';
import { useFormState, useFormStatus } from 'react-dom';
import { useSearchParams } from 'next/navigation';
import { BRAND_TEAL, BrandLogo } from '@/components/pms/brand';
import { PropertyStripe } from '@/components/pms/app-shell';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { loginAction } from './actions';

function Submit() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="touch" disabled={pending} className="w-full">{pending ? 'Đang đăng nhập…' : 'Đăng nhập'}</Button>;
}

export default function LoginPage() {
  const [state, action] = useFormState(loginAction, undefined);
  const sp = useSearchParams();
  return (
    <div className="mx-auto mt-6 max-w-sm overflow-hidden rounded-2xl border bg-card shadow-float sm:mt-16">
      <div className="px-6 pb-5 pt-6 text-center text-white" style={{ backgroundColor: BRAND_TEAL }}>
        <BrandLogo className="mx-auto w-48 rounded-none" name="Le Collection" />
        <p className="mt-1 text-sm text-white/75">Quản lý khách sạn và spa tại Phú Quốc</p>
      </div>
      <PropertyStripe />
      <form action={action} className="space-y-4 p-6">
        {sp.get('expired') && <Alert variant="warning">Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.</Alert>}
        <input type="hidden" name="next" value={sp.get('next') ?? '/'} />
        <Field label="Tên đăng nhập" htmlFor="username">
          <Input id="username" name="username" autoComplete="username" autoCapitalize="none" required />
        </Field>
        <Field label="Mật khẩu" htmlFor="password">
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        {state?.error && <Alert variant="destructive">{state.error}</Alert>}
        <Submit />
      </form>
    </div>
  );
}
