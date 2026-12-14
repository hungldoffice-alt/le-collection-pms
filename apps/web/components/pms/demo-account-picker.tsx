'use client';

/** Điền tên đăng nhập demo vào ô "Tên đăng nhập" của trang đăng nhập, rồi chuyển sang ô mật khẩu. */
export function DemoAccountPicker({ accounts }: { accounts: { username: string; label: string }[] }) {
  const fill = (username: string) => {
    const u = document.getElementById('username') as HTMLInputElement | null;
    if (!u) return;
    u.value = username;
    (document.getElementById('password') as HTMLInputElement | null)?.focus();
  };
  return (
    <div className="mt-3 grid grid-cols-2 gap-2">
      {accounts.map((a) => (
        <button key={a.username} type="button" onClick={() => fill(a.username)} className="min-h-11 rounded-lg border px-2 py-1.5 text-left hover:bg-muted">
          <span className="block text-xs font-medium">{a.label}</span>
          <span className="block font-mono text-[11px] text-muted-foreground">{a.username}</span>
        </button>
      ))}
    </div>
  );
}
