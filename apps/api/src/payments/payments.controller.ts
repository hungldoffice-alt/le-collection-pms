import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Public, R, Perm } from '../auth/decorators';
import { Body, Controller, Get, Headers, Patch, HttpCode, HttpException, HttpStatus, Ip, Param, ParseUUIDPipe, Post, Query, Req, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { BankTransactionStatus } from '@lc/db';
import type { Request } from 'express';
import { CreatePaymentAccountDto, CreatePaymentRequestDto, ManualMatchDto, UpdatePaymentAccountDto } from './dto';
import { PaymentAccountsService } from './payment-accounts';
import { PaymentsService } from './payments.service';
import { RedisService } from '../redis/redis.service';
import { parseCasso, parseSepay, verifyCasso, verifySepay } from './providers';

@Controller()
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly accounts: PaymentAccountsService,
    private readonly redis: RedisService,
  ) {}

  /** Giới hạn webhook theo IP (mặc định 120 lần/phút). Redis lỗi thì cho qua: không được làm mất giao dịch ngân hàng. */
  private async webhookLimit(ip: string) {
    const ok = await this.redis.rateLimit(`webhook:${ip}`, +(process.env.WEBHOOK_RATE_LIMIT ?? 120), 60).catch(() => true);
    if (!ok) throw new HttpException({ statusCode: 429, message: 'Quá nhiều yêu cầu webhook' }, HttpStatus.TOO_MANY_REQUESTS);
  }

  /** Tạo mã VietQR động cho folio. Bỏ trống amount = toàn bộ số dư. */
  @Allow(R.CASHIER, 'folio')
  @Post('folios/:id/payment-requests')
  @Perm('CH.PAYMENT')
  create(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreatePaymentRequestDto, @CurrentUser() u?: AuthUser) {
    return this.payments.createRequest(id, dto.amount, u?.username, dto.bankCode);
  }

  /** Công khai: trang QR của khách đọc trạng thái theo mã */
  @Public()
  @Get('payment-requests/:ref')
  async get(@Param('ref') ref: string) {
    const r = await this.payments.getByRef(ref.toUpperCase());
    // propertyId (mã cơ sở, không nhạy cảm): trang QR tô theo bảng màu của cơ sở
    const { paymentRef, propertyId, amount, received, status, bankBin, accountNo, accountName, qrPayload, expiresAt, expired, reservationCode, holdsRoom, roomReleased } = r;
    return { paymentRef, propertyId, amount, received, status, bankBin, accountNo, accountName, qrPayload, expiresAt, expired, reservationCode, holdsRoom, roomReleased };
  }

  @Allow(R.CASHIER, 'paymentRequest')
  @Post('payment-requests/:ref/cancel')
  @Perm('CH.PAYMENT')
  cancel(@Param('ref') ref: string, @CurrentUser() u?: AuthUser) {
    return this.payments.cancelRequest(ref.toUpperCase(), u?.username);
  }

  @Allow(R.FINANCE, 'any')
  @Get('bank-transactions')
  list(@Query('status') status?: BankTransactionStatus) {
    return this.payments.listTransactions(status && status in BankTransactionStatus ? status : undefined);
  }

  /** Nhật ký webhook ngân hàng: mỗi giao dịch một dòng, số lần ngân hàng gọi lại, kết quả gạch nợ */
  @Allow(R.FINANCE, 'any')
  @Get('payment-webhook-logs')
  webhookLogs(@Query('bookingCode') bookingCode?: string, @Query('outcome') outcome?: string) {
    return this.payments.webhookLogs({ bookingCode, outcome });
  }

  /** Tài khoản nhận VietQR theo ngân hàng (VCB, BIDV…) */
  @Allow(R.FINANCE, 'any')
  @Get('payment-accounts')
  listAccounts() {
    return this.accounts.list();
  }

  @Allow(R.ADMIN, 'any')
  @Post('payment-accounts')
  createAccount(@Body() dto: CreatePaymentAccountDto, @CurrentUser() u: AuthUser) {
    return this.accounts.create(dto, u);
  }

  @Allow(R.ADMIN, 'any')
  @Patch('payment-accounts/:id')
  updateAccount(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePaymentAccountDto, @CurrentUser() u: AuthUser) {
    return this.accounts.update(id, dto, u);
  }

  @Allow(R.FINANCE, 'body:folioId')
  @Post('bank-transactions/:id/match')
  @Perm('CH.PAYMENT')
  match(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ManualMatchDto, @CurrentUser() u?: AuthUser) {
    return this.payments.matchManually(id, dto.folioId, u?.username);
  }

  /** Webhook SePay: cấu hình URL https://<api>/api/webhooks/sepay, xác thực API Key hoặc HMAC. */
  @Public()
  @Post('webhooks/sepay')
  @HttpCode(200)
  async sepay(@Ip() ip: string, @Req() req: RawBodyRequest<Request>, @Body() body: Record<string, unknown>, @Headers('authorization') authorization?: string, @Headers('x-sepay-signature') signature?: string, @Headers('x-sepay-timestamp') timestamp?: string) {
    await this.webhookLimit(ip);
    body ??= {}; // gọi không có thân: không để rơi vào lỗi 500
    const cfg = { apiKey: process.env.SEPAY_WEBHOOK_API_KEY, secret: process.env.SEPAY_WEBHOOK_SECRET };
    if (!cfg.apiKey && !cfg.secret) throw new ServiceUnavailableException('Chưa cấu hình webhook SePay');
    if (!verifySepay({ authorization, signature, timestamp }, req.rawBody ?? Buffer.from(JSON.stringify(body)), cfg)) throw new UnauthorizedException('Sai xác thực webhook');
    const r = await this.payments.ingest(parseSepay(body));
    return { success: true, status: r.status, duplicate: r.duplicate };
  }

  /** Webhook Casso v2: URL https://<api>/api/webhooks/casso, khoá bảo mật đặt ở CASSO_WEBHOOK_SECRET. */
  @Public()
  @Post('webhooks/casso')
  @HttpCode(200)
  async casso(@Ip() ip: string, @Body() body: Record<string, unknown>, @Headers('x-casso-signature') signature?: string) {
    await this.webhookLimit(ip);
    body ??= {};
    const secret = process.env.CASSO_WEBHOOK_SECRET;
    if (!secret) throw new ServiceUnavailableException('Chưa cấu hình webhook Casso');
    if (!verifyCasso(signature, body, secret)) throw new UnauthorizedException('Sai chữ ký webhook');
    const r = await this.payments.ingest(parseCasso(body));
    return { error: 0, status: r.status, duplicate: r.duplicate };
  }
}
