import { AutomationService } from '../automation/automation.service';
import { VoiceAnnouncer } from '../announcements/voice-announcer.service';
import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { BankTransactionStatus, FolioStatus, PaymentMethod, PaymentRequestStatus, Prisma } from '@lc/db';
import { BANK_BINS, buildVietQr, findPaymentRef, newPaymentRef, paymentRefPrefix, reconcileVietQRPayment } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { legalEntityFor } from '../common/legal-entity';
import { FolioService } from '../folio/folio.service';
import { PrismaService, Tx, isUniqueViolation } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { BankTxn } from './providers';
import { bankFromGateway, pickPaymentAccountTx } from './payment-accounts';
import { convertSoftHoldTx } from '../common/soft-hold-convert';

export function bankConfig() {
  return {
    bankBin: process.env.VIETQR_BANK_BIN ?? BANK_BINS.MB,
    accountNo: process.env.VIETQR_ACCOUNT_NO ?? '',
    accountName: process.env.VIETQR_ACCOUNT_NAME ?? '',
    ttlMinutes: +(process.env.PAYMENT_QR_TTL_MINUTES ?? 30),
  };
}

const json = (v: unknown) => JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;

/** Cùng (ngân hàng, mã giao dịch ngân hàng) đã có trong nhật ký webhook: không xử lý lại */
class DuplicateBankTxn extends Error {}

/** Khoá chống trùng của một giao dịch ngân hàng: ngân hàng nhận + mã giao dịch của ngân hàng (số FT); thiếu thì dùng mã của nhà cung cấp */
export interface BankKey {
  bankCode: string;
  bankTransactionId: string;
  prefixes: string[];
}

/**
 * VietQR động: mỗi yêu cầu thanh toán có payment_ref riêng in vào nội dung chuyển khoản. Khi ngân hàng
 * báo tiền vào (qua SePay hoặc Casso), hệ thống tìm payment_ref, ghi Payment VIETQR vào folio và báo realtime.
 * Một giao dịch ngân hàng chỉ được xử lý một lần nhờ UNIQUE(provider, provider_txn_id).
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly folio: FolioService,
    private readonly audit: AuditService,
    private readonly rt: RealtimeGateway,
    @Optional() private readonly voice?: VoiceAnnouncer,
    @Optional() private readonly automation?: AutomationService,
  ) {}

  /** expiresAt: mã gắn với một lần giữ phòng thì hết hạn cùng lúc giữ phòng; bỏ trống = PAYMENT_QR_TTL_MINUTES */
  async createRequest(folioId: string, amount?: string, actor?: string, bankCode?: string, expiresAt?: Date) {
    const base = bankConfig();
    return this.prisma.$transaction(async (tx) => {
      const folio = await tx.folio.findUnique({ where: { id: folioId } });
      if (!folio) throw new NotFoundException('Không có folio');
      // Phase 56: tiền vào tài khoản của pháp nhân sở hữu cơ sở (mặc định: tài khoản công ty trong VIETQR_*)
      const le = await legalEntityFor(tx, folio.propertyId);
      // 20/12/2026: tài khoản nhận theo ngân hàng (VCB, BIDV…) nếu đã khai báo; chưa có thì cấu hình cũ
      const account = await pickPaymentAccountTx(tx, folio.propertyId, !!le.organizationId, bankCode);
      const cfg = account ? { ...base, bankBin: account.bankBin, accountNo: account.accountNo, accountName: account.accountName } : { ...base, ...le.bank };
      if (!cfg.accountNo) throw new ConflictException(le.organizationId ? `Pháp nhân ${le.name} chưa khai báo tài khoản nhận tiền` : 'Chưa cấu hình tài khoản nhận tiền (VIETQR_ACCOUNT_NO)');
      if (folio.status === FolioStatus.CLOSED) throw new ConflictException('Folio đã đóng');
      const want = amount !== undefined ? BigInt(amount) : await this.folio.balanceTx(tx, folioId);
      if (want <= 0n) throw new BadRequestException('Folio không còn số dư cần thu');
      for (let i = 0; i < 5; i++) {
        const paymentRef = newPaymentRef(undefined, account?.memoPrefix ?? 'LC');
        if (await tx.paymentRequest.findUnique({ where: { paymentRef } })) continue;
        const qrPayload = buildVietQr({ bankBin: cfg.bankBin, accountNo: cfg.accountNo, amount: want, memo: paymentRef });
        const req = await tx.paymentRequest.create({
          data: { paymentRef, folioId, propertyId: folio.propertyId, amount: want, bankBin: cfg.bankBin, accountNo: cfg.accountNo, accountName: cfg.accountName, qrPayload, expiresAt: expiresAt ?? new Date(Date.now() + cfg.ttlMinutes * 60_000), createdBy: actor, paymentAccountId: account?.id ?? null, bankCode: account?.bankCode ?? null },
        });
        await this.audit.log(tx, { actor, propertyId: folio.propertyId, action: 'payment_request.create', entity: 'payment_request', entityId: req.id, after: { paymentRef, amount: want, bankCode: account?.bankCode ?? null } });
        return req;
      }
      throw new ConflictException('Không sinh được mã thanh toán, thử lại');
    });
  }

  async getByRef(ref: string) {
    const r = await this.prisma.paymentRequest.findUnique({ where: { paymentRef: ref } });
    if (!r) throw new NotFoundException('Không có yêu cầu thanh toán');
    const folio = await this.prisma.folio.findUnique({ where: { id: r.folioId }, select: { reservation: { select: { code: true, holdExpiresAt: true, status: true, cancelledAt: true } } } });
    // roomReleased: đặt phòng đã huỷ sau khi tạo mã này thì trang QR không mời chuyển nữa. Mã tạo sau khi huỷ (thu phí huỷ) vẫn trả được
    const res = folio?.reservation;
    // holdsRoom: phòng chỉ được giữ chờ khoản này, quá hạn là nhả phòng, trang QR không mời khách chuyển nữa
    return { ...r, reservationCode: folio?.reservation?.code ?? null, holdsRoom: !!folio?.reservation?.holdExpiresAt, roomReleased: res?.status === 'CANCELLED' && !!res.cancelledAt && r.createdAt < res.cancelledAt, expired: r.status === PaymentRequestStatus.PENDING && r.expiresAt < new Date() };
  }

  async cancelRequest(ref: string, actor?: string) {
    const r = await this.prisma.paymentRequest.findUnique({ where: { paymentRef: ref } });
    if (!r) throw new NotFoundException('Không có yêu cầu thanh toán');
    if (r.status !== PaymentRequestStatus.PENDING) throw new ConflictException(`Yêu cầu đang ở trạng thái ${r.status}`);
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.paymentRequest.update({ where: { id: r.id }, data: { status: PaymentRequestStatus.CANCELLED } });
      await this.audit.log(tx, { actor, propertyId: r.propertyId, action: 'payment_request.cancel', entity: 'payment_request', entityId: r.id });
      return out;
    });
  }

  /** Có tài khoản nhận nào đã khai báo cho cơ sở (hoặc chung chuỗi) không: đặt phòng online dùng để quyết định có tạo QR */
  async hasAccount(propertyId: string) {
    return !!process.env.VIETQR_ACCOUNT_NO || (await this.prisma.paymentAccount.count({ where: { isActive: true, OR: [{ propertyId }, { propertyId: null }] } })) > 0;
  }

  /** Ngân hàng nhận + mã giao dịch ngân hàng của một giao dịch webhook (khoá chống gạch nợ hai lần) */
  async bankKey(t: BankTxn): Promise<BankKey> {
    const accounts = await this.prisma.paymentAccount.findMany({ select: { bankCode: true, accountNo: true, memoPrefix: true } });
    const prefixes = accounts.map((a) => a.memoPrefix);
    const ref = findPaymentRef(t.content, prefixes);
    const pre = ref ? paymentRefPrefix(ref, prefixes) : null;
    const raw = (t.raw ?? {}) as Record<string, unknown>;
    const data = (raw.data && typeof raw.data === 'object' ? raw.data : {}) as Record<string, unknown>;
    const bankCode =
      accounts.find((a) => t.accountNumber && a.accountNo === t.accountNumber)?.bankCode ??
      accounts.find((a) => a.memoPrefix === pre)?.bankCode ??
      bankFromGateway(raw.gateway ?? data.bankAbbreviation ?? data.bankName) ??
      t.provider;
    return { bankCode, bankTransactionId: t.bankReference?.trim() || `${t.provider}:${t.providerTxnId}`, prefixes };
  }

  /** Gọi lại cùng giao dịch: tăng số lần nhận trong nhật ký, trả kết quả cũ */
  private async duplicateOf(t: BankTxn, key: BankKey) {
    const log = await this.prisma.paymentWebhookLog.update({
      where: { bankCode_bankTransactionId: { bankCode: key.bankCode, bankTransactionId: key.bankTransactionId } },
      data: { attempts: { increment: 1 }, lastReceivedAt: new Date() },
      include: { bankTx: true },
    }).catch(() => null);
    const transaction = log?.bankTx ?? (await this.prisma.bankTransaction.findUnique({ where: { provider_providerTxnId: { provider: t.provider, providerTxnId: t.providerTxnId } } }));
    return { duplicate: true, transaction, status: transaction?.status ?? BankTransactionStatus.MATCHED, outcome: log?.outcome ?? null };
  }

  /**
   * Xử lý một giao dịch ngân hàng. Gửi lại cùng giao dịch (cùng nhà cung cấp, hoặc cùng ngân hàng + mã giao dịch ngân hàng
   * từ nhà cung cấp khác) trả về kết quả cũ, không ghi tiền lần hai.
   */
  async ingest(t: BankTxn) {
    const key = await this.bankKey(t);
    const existing = await this.prisma.bankTransaction.findUnique({ where: { provider_providerTxnId: { provider: t.provider, providerTxnId: t.providerTxnId } } });
    if (existing) return this.duplicateOf(t, key);
    if (await this.prisma.paymentWebhookLog.findUnique({ where: { bankCode_bankTransactionId: { bankCode: key.bankCode, bankTransactionId: key.bankTransactionId } }, select: { id: true } })) return this.duplicateOf(t, key);
    let result;
    try {
      result = await this.prisma.$transaction((tx) => this.ingestTx(tx, t, key), { maxWait: 20_000, timeout: 30_000 });
    } catch (e) {
      if (e instanceof DuplicateBankTxn || isUniqueViolation(e)) return this.duplicateOf(t, key);
      throw e;
    }
    if (result.event) {
      this.rt.emit(result.event.rooms, 'payment.received', result.event.payload);
      const ev = result.event.payload;
      void this.voice?.transferReceived({ propertyId: ev.propertyId, folioId: ev.folioId, amount: ev.amount, match: ev.match });
      if (ev.paymentId) this.automation?.fire('PAYMENT_RECEIVED', ev.propertyId, ev.paymentId);
      // Khách chuyển thiếu / thừa so với mã QR: báo ngay màn lễ tân của cơ sở, không coi là đã thanh toán đủ
      const p = result.event.payload;
      if (p.match !== 'MATCHED_FULL') {
        this.rt.emit([`property:${p.propertyId}`], 'payment.mismatch', { paymentRef: p.paymentRef, folioId: p.folioId, kind: p.match === 'MATCHED_PARTIAL' ? 'UNDERPAID' : 'OVERPAID', requested: p.requested, received: p.received, difference: p.received - p.requested });
      }
      // Tiền về sau khi đặt phòng đã tự huỷ vì hết hạn giữ chỗ: tiền nằm trên folio, lễ tân khôi phục đặt phòng hoặc hoàn tiền
      if (p.late) this.rt.emit([`property:${p.propertyId}`], 'payment.late', { paymentRef: p.paymentRef, folioId: p.folioId, reservationCode: p.bookingCode, amount: p.amount });
    }
    return { duplicate: false, transaction: result.txn, status: result.txn.status, outcome: result.outcome };
  }

  private async ingestTx(tx: Tx, t: BankTxn, key: BankKey) {
    // Ghi nhật ký trước tiên: UNIQUE(bank_code, bank_transaction_id) khoá giao dịch song song cùng mã, cái đến sau thấy trùng
    const logged = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO payment_webhook_logs (id, provider, bank_code, bank_transaction_id, amount, payload)
      VALUES (gen_random_uuid(), ${t.provider}, ${key.bankCode}, ${key.bankTransactionId}, ${t.amount}, ${JSON.stringify(t.raw ?? {})}::jsonb)
      ON CONFLICT (bank_code, bank_transaction_id) DO NOTHING RETURNING id`;
    if (!logged.length) throw new DuplicateBankTxn();
    const logId = logged[0].id;
    const finish = (outcome: string, extra: { bankTxId?: string; paymentRef?: string | null; bookingCode?: string | null } = {}) =>
      tx.paymentWebhookLog.update({ where: { id: logId }, data: { outcome, ...extra } });

    const base = { provider: t.provider, providerTxnId: t.providerTxnId, accountNumber: t.accountNumber, amount: t.amount, content: t.content, bankReference: t.bankReference, occurredAt: t.occurredAt, raw: json(t.raw) };
    const record = (status: BankTransactionStatus, note: string, extra: { paymentRequestId?: string; paymentId?: string } = {}) => tx.bankTransaction.create({ data: { ...base, status, note, ...extra } });
    const done = async (status: BankTransactionStatus, note: string, outcome: string, extra: { paymentRequestId?: string; paymentRef?: string } = {}) => {
      const txn = await record(status, note, { paymentRequestId: extra.paymentRequestId });
      await finish(outcome, { bankTxId: txn.id, paymentRef: extra.paymentRef ?? null });
      return { txn, outcome, event: null };
    };

    if (t.direction === 'out' || t.amount <= 0n) return done(BankTransactionStatus.IGNORED, 'Tiền ra, không xử lý', 'IGNORED');
    const ref = findPaymentRef(t.content, key.prefixes);
    if (!ref) return done(BankTransactionStatus.UNMATCHED, 'Không có mã thanh toán trong nội dung', 'UNMATCHED');
    const req = await tx.paymentRequest.findUnique({ where: { paymentRef: ref } });
    if (!req) return done(BankTransactionStatus.UNMATCHED, `Mã ${ref} không tồn tại`, 'UNMATCHED', { paymentRef: ref });
    // Khoá yêu cầu để hai giao dịch cùng mã không cộng sai số đã nhận.
    await tx.$queryRaw`SELECT id FROM payment_requests WHERE id = ${req.id}::uuid FOR UPDATE`;
    const folio = await tx.folio.findUniqueOrThrow({ where: { id: req.folioId } });
    if (folio.status === FolioStatus.CLOSED) return done(BankTransactionStatus.UNMATCHED, `Folio của mã ${ref} đã đóng`, 'UNMATCHED', { paymentRequestId: req.id, paymentRef: ref });

    const payment = await this.folio.payTx(tx, { folioId: req.folioId, method: PaymentMethod.VIETQR, amount: t.amount, reference: `${t.provider}:${t.providerTxnId} ${ref}`, actor: 'bank-webhook' });
    // Phase 37: đặt online chờ chuyển khoản đã nhận tiền thì bỏ hạn giữ phòng (không bị tự huỷ nữa).
    // Tiền về sau khi đã tự huỷ vẫn ghi vào folio (không mất tiền) và ghi nhật ký để lễ tân khôi phục đặt phòng hoặc hoàn tiền.
    let bookingCode: string | null = null;
    let late = false;
    if (folio.reservationId) {
      // Phase 166: giữ phòng chờ cọc từ hộp thư khách nhận được tiền thì xác nhận đặt phòng (khoá payment_requests → soft_holds như bộ quét)
      await convertSoftHoldTx(tx, folio.reservationId, this.audit);
      const r = await tx.reservation.findUnique({ where: { id: folio.reservationId }, select: { id: true, status: true, holdExpiresAt: true, propertyId: true, code: true } });
      bookingCode = r?.code ?? null;
      // Hết hạn giữ chỗ nhưng bộ quét chưa huỷ: phòng vẫn đang giữ (room_nights còn), nhận tiền thì giữ luôn đặt phòng
      if (r?.holdExpiresAt && r.status === 'CONFIRMED') await tx.reservation.update({ where: { id: r.id }, data: { holdExpiresAt: null } });
      if (r?.status === 'CANCELLED') {
        late = true;
        await this.audit.log(tx, { actor: 'bank-webhook', propertyId: r.propertyId, action: 'reservation.late_payment', entity: 'reservation', entityId: r.id, after: { code: r.code, amount: t.amount.toString(), paymentRef: ref } });
      }
    }
    const fresh = await tx.paymentRequest.findUniqueOrThrow({ where: { id: req.id } });
    const received = fresh.received + t.amount;
    // Đối soát theo số tiền: thiếu thì giữ PARTIAL (không bao giờ coi là đã trả đủ), thừa thì phần dư thành tiền dư của khách trên folio
    const match = reconcileVietQRPayment(received, fresh.amount);
    const status = match.status === 'MATCHED_PARTIAL' ? PaymentRequestStatus.PARTIAL : PaymentRequestStatus.PAID;
    await tx.paymentRequest.update({ where: { id: req.id }, data: { received, status, paidAt: status === PaymentRequestStatus.PAID ? new Date() : null } });
    const txn = await record(BankTransactionStatus.MATCHED, match.status === 'MATCHED_OVERPAID' ? `Nhận thừa ${match.overpaid}` : match.status === 'MATCHED_PARTIAL' ? `Còn thiếu ${match.outstanding}` : '', { paymentRequestId: req.id, paymentId: payment.id });
    const outcome = late ? 'LATE_AFTER_HOLD' : match.status === 'MATCHED_FULL' ? 'MATCHED' : match.status;
    await finish(outcome, { bankTxId: txn.id, paymentRef: ref, bookingCode });
    const balance = await this.folio.balanceTx(tx, req.folioId);
    return {
      txn,
      outcome,
      event: { rooms: [`folio:${req.folioId}`, `pay:${ref}`, `property:${req.propertyId}`], payload: { paymentRef: ref, folioId: req.folioId, propertyId: req.propertyId, amount: t.amount, received, requested: fresh.amount, status, match: match.status, balance, paymentId: payment.id, bookingCode, late } },
    };
  }

  /** Nhật ký webhook (kế toán đối soát): mới nhất trước */
  webhookLogs(q: { bookingCode?: string; outcome?: string }) {
    return this.prisma.paymentWebhookLog.findMany({
      where: { ...(q.bookingCode ? { bookingCode: q.bookingCode } : {}), ...(q.outcome ? { outcome: q.outcome } : {}) },
      orderBy: { firstReceivedAt: 'desc' },
      take: 200,
      select: { id: true, provider: true, bankCode: true, bankTransactionId: true, amount: true, paymentRef: true, bookingCode: true, outcome: true, attempts: true, firstReceivedAt: true, lastReceivedAt: true, bankTxId: true },
    });
  }

  listTransactions(status?: BankTransactionStatus) {
    return this.prisma.bankTransaction.findMany({ where: status ? { status } : {}, orderBy: { receivedAt: 'desc' }, take: 200, select: { id: true, provider: true, providerTxnId: true, amount: true, content: true, status: true, note: true, occurredAt: true, receivedAt: true, paymentRequestId: true, paymentId: true } });
  }

  /** Kế toán gán tay một giao dịch chưa khớp vào folio. */
  async matchManually(id: string, folioId: string, actor?: string) {
    const out = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM bank_transactions WHERE id = ${id}::uuid FOR UPDATE`;
      const t = await tx.bankTransaction.findUnique({ where: { id } });
      if (!t) throw new NotFoundException('Không có giao dịch');
      if (t.status !== BankTransactionStatus.UNMATCHED) throw new ConflictException(`Giao dịch đang ở trạng thái ${t.status}`);
      const p = await this.folio.payTx(tx, { folioId, method: PaymentMethod.VIETQR, amount: t.amount, reference: `${t.provider}:${t.providerTxnId} (gán tay)`, actor });
      const upd = await tx.bankTransaction.update({ where: { id }, data: { status: BankTransactionStatus.MATCHED, paymentId: p.id, note: `Gán tay vào folio ${folioId}` } });
      await tx.paymentWebhookLog.updateMany({ where: { bankTxId: id }, data: { outcome: 'MATCHED_MANUAL' } });
      await this.audit.log(tx, { actor, propertyId: p.propertyId, action: 'bank_transaction.manual_match', entity: 'bank_transaction', entityId: id, after: { folioId, paymentId: p.id }, sensitive: true });
      return { upd, p, balance: await this.folio.balanceTx(tx, folioId) };
    });
    this.rt.emit([`folio:${folioId}`, `property:${out.p.propertyId}`], 'payment.received', { folioId, propertyId: out.p.propertyId, amount: out.p.amount, balance: out.balance, paymentId: out.p.id });
    return out.upd;
  }
}
