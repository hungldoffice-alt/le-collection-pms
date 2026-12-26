import { Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { PrismaService } from '../prisma/prisma.service';
import type { TemplateVars } from './render';

export interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
  /** Lỗi không nên thử lại (mẫu sai, số sai, chưa cấu hình) */
  permanent?: boolean;
}

type Fetch = typeof fetch;

/**
 * Zalo Notification Service: POST business.openapi.zalo.me/message/template, header access_token.
 * Access token sống ~25 giờ; tự làm mới bằng refresh token (đổi mới mỗi lần) lưu ở bảng zalo_tokens.
 * Cấu hình: ZALO_APP_ID, ZALO_APP_SECRET, ZALO_REFRESH_TOKEN (lần đầu), ZNS_MODE=development khi thử nghiệm.
 */
export class ZnsProvider {
  private readonly log = new Logger('ZNS');
  constructor(
    private readonly prisma: PrismaService,
    private readonly http: Fetch = fetch,
  ) {}

  configured() {
    return !!(process.env.ZALO_APP_ID && process.env.ZALO_APP_SECRET && (process.env.ZALO_REFRESH_TOKEN || process.env.ZALO_ACCESS_TOKEN));
  }

  /** Phase 165: dùng chung cho tin tư vấn (CS) trong hộp thư Zalo OA */
  async token(force = false): Promise<string> {
    const row = await this.prisma.zaloToken.findUnique({ where: { id: 'oa' } });
    if (row && !force && row.expiresAt.getTime() > Date.now() + 5 * 60_000) return row.accessToken;
    if (!row && !force && process.env.ZALO_ACCESS_TOKEN) return process.env.ZALO_ACCESS_TOKEN;
    const refresh = row?.refreshToken ?? process.env.ZALO_REFRESH_TOKEN;
    if (!refresh) throw new Error('Chưa có ZALO_REFRESH_TOKEN');
    const r = await this.http('https://oauth.zaloapp.com/v4/oa/access_token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', secret_key: process.env.ZALO_APP_SECRET ?? '' },
      body: new URLSearchParams({ refresh_token: refresh, app_id: process.env.ZALO_APP_ID ?? '', grant_type: 'refresh_token' }),
    });
    const j = (await r.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: string | number; error?: number; error_name?: string };
    if (!j.access_token || !j.refresh_token) throw new Error(`Làm mới token Zalo thất bại: ${j.error_name ?? j.error ?? r.status}`);
    const expiresAt = new Date(Date.now() + Number(j.expires_in ?? 90_000) * 1000);
    await this.prisma.zaloToken.upsert({ where: { id: 'oa' }, create: { id: 'oa', accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt }, update: { accessToken: j.access_token, refreshToken: j.refresh_token, expiresAt } });
    return j.access_token;
  }

  async send(phone84: string, templateId: string, vars: TemplateVars, trackingId: string): Promise<SendResult> {
    if (!this.configured()) return { ok: false, error: 'Chưa cấu hình Zalo OA (ZALO_APP_ID, ZALO_APP_SECRET, ZALO_REFRESH_TOKEN)', permanent: true };
    // Tham số ZNS là chuỗi, tối đa 30 ký tự với tên khách; cắt bớt để không bị Zalo từ chối
    const data = Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, String(v ?? '').slice(0, k.endsWith('_url') ? 200 : 100)]));
    const body = JSON.stringify({ phone: phone84, template_id: templateId, template_data: data, tracking_id: trackingId, ...(process.env.ZNS_MODE === 'development' ? { mode: 'development' } : {}) });
    const call = async (token: string) => {
      const r = await this.http('https://business.openapi.zalo.me/message/template', { method: 'POST', headers: { 'content-type': 'application/json', access_token: token }, body });
      return (await r.json().catch(() => ({ error: r.status, message: 'Phản hồi không đọc được' }))) as { error: number; message?: string; data?: { msg_id?: string } };
    };
    try {
      let j = await call(await this.token());
      if (j.error === -216 || j.error === -124) j = await call(await this.token(true)); // token hết hạn
      if (j.error === 0) return { ok: true, providerId: j.data?.msg_id };
      // -224..-227: mẫu chưa duyệt, số sai, dữ liệu sai: thử lại cũng vô ích
      return { ok: false, error: `ZNS ${j.error}: ${j.message ?? ''}`.trim(), permanent: [-108, -118, -224, -225, -226, -227].includes(j.error) };
    } catch (e) {
      this.log.warn(String(e));
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/**
 * WhatsApp Cloud API (Meta): POST graph.facebook.com/<version>/<PHONE_NUMBER_ID>/messages, mẫu tin đã duyệt
 * với tham số đặt tên (named parameters) trùng tên biến. Cấu hình: WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TOKEN
 * (system user token), WHATSAPP_API_VERSION (mặc định v27.0).
 */
export class WhatsAppProvider {
  constructor(private readonly http: Fetch = fetch) {}

  configured() {
    return !!(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TOKEN);
  }

  async send(to: string, templateName: string, language: string, vars: TemplateVars): Promise<SendResult> {
    if (!this.configured()) return { ok: false, error: 'Chưa cấu hình WhatsApp (WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_TOKEN)', permanent: true };
    const v = process.env.WHATSAPP_API_VERSION ?? 'v27.0';
    const parameters = Object.entries(vars).filter(([, x]) => x !== undefined && x !== '').map(([k, x]) => ({ type: 'text', parameter_name: k, text: String(x) }));
    try {
      const r = await this.http(`https://graph.facebook.com/${v}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
        body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'template', template: { name: templateName, language: { code: language }, components: [{ type: 'body', parameters }] } }),
      });
      const j = (await r.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code?: number; message?: string } };
      if (r.ok && j.messages?.[0]?.id) return { ok: true, providerId: j.messages[0].id };
      // 132xxx: lỗi mẫu; 131026: số không dùng WhatsApp; 401/403: token sai
      const code = j.error?.code ?? r.status;
      return { ok: false, error: `WhatsApp ${code}: ${j.error?.message ?? ''}`.trim(), permanent: code === 131026 || (code >= 132000 && code < 133000) || r.status === 401 || r.status === 403 };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/** Email qua SMTP (SMTP_URL, vd smtps://user:pass@smtp.zoho.com:465). SMTP_URL=json: không gửi thật, dùng cho thử nghiệm. */
export class EmailProvider {
  private transporter: Transporter | null = null;

  configured() {
    return !!process.env.SMTP_URL;
  }

  private tx() {
    this.transporter ??= process.env.SMTP_URL === 'json' ? nodemailer.createTransport({ jsonTransport: true }) : nodemailer.createTransport(process.env.SMTP_URL);
    return this.transporter;
  }

  async send(to: string, subject: string, text: string, attachments?: { filename: string; content: Buffer }[]): Promise<SendResult> {
    if (!this.configured()) return { ok: false, error: 'Chưa cấu hình máy chủ gửi email (SMTP_URL)', permanent: true };
    try {
      const info = await this.tx().sendMail({ from: process.env.MAIL_FROM ?? 'Le Collection <no-reply@lecollection.vn>', replyTo: process.env.MAIL_REPLY_TO || undefined, to, subject, text, attachments });
      return { ok: true, providerId: info.messageId };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}
