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
  return <Button type="submit" size="touch" disabled={pending} className="lc-sheen w-full rounded-xl">{pending ? 'Đang đăng nhập…' : 'Đăng nhập'}</Button>;
}

export function LoginForm() {
  const [state, action] = useFormState(loginAction, undefined);
  const sp = useSearchParams();
  return (
    <div className="mx-auto mt-4 grid max-w-sm overflow-hidden rounded-[1.75rem] border bg-card shadow-float sm:mt-12 lg:max-w-4xl lg:grid-cols-[1.1fr_1fr]">
      <div className="lc-aura flex flex-col items-center justify-center px-6 pb-6 pt-7 text-center text-white lg:py-14" style={{ backgroundColor: BRAND_TEAL }}>
        <span className="lc-arch -left-10 bottom-0 hidden h-72 w-48 lg:block" aria-hidden />
        <span className="lc-arch -right-6 top-10 hidden h-56 w-36 lg:block" aria-hidden />
        {/* Khung vòm cùng tông (Quy chuẩn 2.0: Teal #0A4C4B / #11605E) quanh logo */}
        <div className="lc-rise mx-auto w-fit rounded-t-full border-2 border-b-0 border-[#11605E] px-8 pt-12 lg:px-10 lg:pt-16">
          <BrandLogo variant="onDark" className="w-44 rounded-none lg:w-52" name="Le Collection" />
        </div>
        <p className="lc-rise mt-2 text-sm text-white/80" style={{ '--i': 1 } as React.CSSProperties}>Quản lý khách sạn và spa tại Phú Quốc</p>
        <p className="lc-rise mt-6 hidden text-xs font-medium uppercase tracking-[0.2em] text-[#E2BE6A] lg:block" style={{ '--i': 2 } as React.CSSProperties}>Đến đảo, như về nhà</p>
      </div>
      <div className="flex flex-col">
      <PropertyStripe />
      <div className="px-6 pt-6 lg:px-10 lg:pt-12">
        <h1 className="lc-rise text-xl font-semibold" style={{ '--i': 2 } as React.CSSProperties}>Chào mừng trở lại</h1>
        <p className="lc-rise text-sm text-muted-foreground" style={{ '--i': 3 } as React.CSSProperties}>Đăng nhập bằng tài khoản PMS của bạn.</p>
      </div>
      <form action={action} className="lc-rise space-y-4 p-6 lg:px-10" style={{ '--i': 4 } as React.CSSProperties}>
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
    </div>
  );
}
