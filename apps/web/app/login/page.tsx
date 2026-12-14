import { Suspense } from 'react';
import { DemoLoginHint, demoMode } from '@/components/pms/demo-banner';
import { LoginForm } from './login-form';

// Đọc DEMO_MODE lúc chạy (bản demo dùng chung bản build với bản thật)
export const dynamic = 'force-dynamic';

export default function LoginPage() {
  return (
    <>
      <Suspense>
        <LoginForm />
      </Suspense>
      {demoMode() && <DemoLoginHint />}
    </>
  );
}
