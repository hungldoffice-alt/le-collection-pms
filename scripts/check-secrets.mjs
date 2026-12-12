#!/usr/bin/env node
/**
 * Phase 32: chặn đưa khoá bí mật vào git (tệp .env, khoá riêng, token API, chuỗi kết nối có mật khẩu thật).
 *   node scripts/check-secrets.mjs            # mọi tệp đang theo dõi (CI)
 *   node scripts/check-secrets.mjs --staged   # tệp sắp commit (.githooks/pre-commit)
 * Dòng cố ý chứa mẫu giống khoá (tài liệu, test) thì thêm chú thích "secret-scan:allow" trên cùng dòng.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const staged = process.argv.includes('--staged');
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const files = (staged ? git('diff', '--cached', '--name-only', '--diff-filter=ACMR') : git('ls-files')).split('\n').filter(Boolean);

const BAD_NAME = [
  [/(^|\/)\.env(\.[^/]*)?$/, (f) => !/\.env\.(example|sample|template)$/.test(f), 'tệp .env'],
  [/\.(pem|key|p12|pfx|jks|keystore)$/i, () => true, 'tệp khoá / chứng thư'],
  [/(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, () => true, 'khoá SSH'],
  [/(^|\/)(credentials|service-account)[^/]*\.json$/i, () => true, 'tệp thông tin đăng nhập'],
  [/(^|\/)deploy\/import\//, () => true, 'dữ liệu nhập (deploy/import)'],
];
const PATTERNS = [
  [/-----BEGIN (RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY( BLOCK)?-----/, 'khoá riêng'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/, 'GitHub token'],
  [/\bxox[abpors]-[A-Za-z0-9-]{10,}\b/, 'Slack token'],
  [/\bsk_live_[A-Za-z0-9]{16,}\b/, 'Stripe live key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}\b/, 'Anthropic API key'],
  [/\bsk-(proj-)?[A-Za-z0-9]{32,}\b/, 'OpenAI API key'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/, 'JWT'],
  // chuỗi kết nối có mật khẩu, trừ mật khẩu mẫu / biến môi trường
  [/\b(postgres(ql)?|redis|mysql|mongodb(\+srv)?|amqp):\/\/[^:\s/'"`]+:(?!postgres@|password@|\$\{|\$[A-Z_]|<|\*+@|x+@|changeme@)[^@\s'"`]{6,}@/i, 'chuỗi kết nối có mật khẩu'],
];
const SKIP = /(^|\/)(pnpm-lock\.yaml|package-lock\.json)$|\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|eot|zip|gz|xlsx|rdb|dump|tsbuildinfo)$/i;

const found = [];
for (const f of files) {
  for (const [re, cond, what] of BAD_NAME) if (re.test(f) && cond(f)) found.push(`${f}: ${what} không được đưa vào git`);
  if (SKIP.test(f)) continue;
  let text;
  try {
    if (statSync(f).size > 2_000_000) continue;
    text = staged ? git('show', `:${f}`) : readFileSync(f, 'utf8');
  } catch {
    continue;
  }
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (line.includes('secret-scan:allow')) return;
    for (const [re, what] of PATTERNS) if (re.test(line)) found.push(`${f}:${i + 1}: nghi là ${what}`);
  });
}
if (found.length) {
  console.error(`Chặn: ${found.length} chỗ nghi là khoá bí mật.`);
  for (const x of found.slice(0, 50)) console.error(`  ${x}`);
  console.error('Gỡ khoá khỏi tệp (để trong deploy/.env trên máy chủ). Nếu là mẫu cố ý, thêm "secret-scan:allow" trên dòng đó.');
  process.exit(1);
}
console.log(`Không thấy khoá bí mật trong ${files.length} tệp${staged ? ' sắp commit' : ''}.`);
