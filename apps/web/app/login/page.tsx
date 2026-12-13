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
        {/* Khung vòm cùng tông (Quy chuẩn 2.0: Teal #0A4C4B / #11605E) quanh logo */}
        <div className="mx-auto w-fit rounded-t-full border-2 border-b-0 border-[#11605E] px-8 pt-12">
          <BrandLogo className="w-44 rounded-none" name="Le Collection" />
        </div>
        <p className="mt-1 text-sm text-white/75">Quản lý khách sạn và spa tại Phú Quốc</p>
      </div>
      <PropertyStripe />
      <form action={action} className="space-y-4 p-6">
        {sp.get('expired') && <Alert variant="warning">Phiên đăng nhập đã hết hạn. Đăng nhập lại để tiếp tục.</Alert>}
        <input type="hidden" name="next" value={sp.get('next') ?? '/'} />
        {state?.mfaToken ? (
          <>
            <input type="hidden" name="mfaToken" value={state.mfaToken} />
            <Field label="Mã xác thực 6 số" htmlFor="code">
              <Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" autoFocus required maxLength={12} />
            </Field>
            <p className="text-xs text-muted-foreground">Mở ứng dụng xác thực trên điện thoại (Google Authenticator, Microsoft Authenticator…) và nhập mã đang hiện. Mất điện thoại: nhập một mã khôi phục.</p>
          </>
        ) : (
          <>
            <Field label="Tên đăng nhập" htmlFor="username">
              <Input id="username" name="username" autoComplete="username" autoCapitalize="none" required />
            </Field>
            <Field label="Mật khẩu" htmlFor="password">
              <Input id="password" name="password" type="password" autoComplete="current-password" required />
            </Field>
          </>
        )}
        {state?.error && <Alert variant="destructive">{state.error}</Alert>}
        <Submit />
      </form>
    </div>
  );
}
