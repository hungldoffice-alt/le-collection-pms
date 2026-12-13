import { BadRequestException, Body, Controller, HttpCode, HttpException, HttpStatus, Injectable, Param, Post, ServiceUnavailableException, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { Role } from '@lc/db';
import { groupIdentityDocuments, maskDocNo, normalizeIdentityDocument, OCR_IMAGE_TYPES, OCR_JSON_SCHEMA, OCR_MAX_IMAGE_BYTES, OCR_MAX_IMAGES, OCR_SYSTEM_PROMPT, ocrPersonToScanned, parseOcrJson, vnToday } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Sensitive } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RedisService } from '../redis/redis.service';
import { AiGatewayService } from './gateway.service';
import type { AiImageType, AiPart } from './providers';

export class OcrDto {
  /** Khách đồng ý cho gửi ảnh giấy tờ ra nhà cung cấp AI để đọc */
  @IsIn(['true']) consent: string;
  /** Đã quét mã QR / MRZ tại máy mà không đọc được (quyết định 13/12/2026: AI chỉ là đường dự phòng) */
  @IsIn(['true']) localTried: string;
  @IsOptional() @IsUUID() reservationId?: string;
}

/** Nhận dạng loại ảnh theo byte đầu (không tin tên tệp hay Content-Type) */
export function sniffImage(b: Buffer): AiImageType | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Bộ AI, phần 2: AI đọc CCCD / CMND / hộ chiếu / thị thực khi máy không đọc được mã QR / MRZ.
 * Ảnh chỉ nằm trong bộ nhớ trong lúc gọi AI rồi bị xoá (không ghi đĩa, không lưu CSDL, không ghi nhật ký).
 * Kết quả chỉ trả về để lễ tân đối chiếu, sửa rồi tự bấm áp dụng vào hồ sơ lưu trú: máy chủ không tự ghi vào hồ sơ khách.
 */
@Injectable()
export class AiOcrService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly redis: RedisService,
    private readonly gw: AiGatewayService,
  ) {}

  async read(propertyId: string, files: Express.Multer.File[] | undefined, dto: OcrDto, u: AuthUser) {
    try {
      const st = await this.gw.state(propertyId);
      const why = this.gw.unavailable(st) ?? (st.ocrMode !== 'FALLBACK' ? 'Đọc giấy tờ bằng AI đang tắt ở cơ sở này' : null);
      if (why) throw new ServiceUnavailableException({ statusCode: 503, code: 'AI_OCR_OFF', message: why });
      const list = files ?? [];
      if (!list.length) throw new BadRequestException('Chọn ít nhất một ảnh giấy tờ');
      if (list.length > OCR_MAX_IMAGES) throw new BadRequestException(`Mỗi lần đọc tối đa ${OCR_MAX_IMAGES} ảnh`);
      const images: { mediaType: AiImageType; data: string }[] = [];
      for (const [i, f] of list.entries()) {
        if (f.size > OCR_MAX_IMAGE_BYTES) throw new BadRequestException(`Ảnh số ${i + 1} lớn quá ${OCR_MAX_IMAGE_BYTES / 1024 / 1024} MB: chụp lại hoặc giảm kích thước`);
        const t = sniffImage(f.buffer);
        if (!t || !(OCR_IMAGE_TYPES as readonly string[]).includes(t)) throw new BadRequestException(`Ảnh số ${i + 1} không phải JPG, PNG hay WEBP`);
        images.push({ mediaType: t, data: f.buffer.toString('base64') });
      }
      if (dto.reservationId) {
        const r = await this.prisma.reservation.findUnique({ where: { id: dto.reservationId }, select: { propertyId: true } });
        if (r?.propertyId !== propertyId) throw new BadRequestException('Đặt phòng không thuộc cơ sở này');
      }
      if (!(await this.redis.rateLimit(`ai-ocr:${u.id}`, +(process.env.AI_OCR_PER_10MIN ?? 30), 600))) throw new HttpException({ statusCode: 429, code: 'AI_OCR_RATE', message: 'Đọc bằng AI nhiều quá trong 10 phút, thử lại sau ít phút' }, HttpStatus.TOO_MANY_REQUESTS);

      const content: AiPart[] = images.flatMap((im, i): AiPart[] => [{ type: 'text', text: `Ảnh số ${i}:` }, { type: 'image', mediaType: im.mediaType, data: im.data }]);
      content.push({ type: 'text', text: `Đọc ${images.length} ảnh giấy tờ trên theo hướng dẫn. Trả về JSON đúng schema.` });
      const r = await this.gw.call({ feature: 'OCR', tier: 'fast', propertyId, actor: u.username, system: OCR_SYSTEM_PROMPT, messages: [{ role: 'user', content }], json: OCR_JSON_SCHEMA as unknown as Record<string, unknown>, maxTokens: 8000, effort: 'low' });
      const raw = parseOcrJson(r.text);
      if (!raw) {
        await this.gw.record({ propertyId, day: new Date(vnToday() + 'T00:00:00Z'), feature: 'OCR', provider: this.gw.config().provider ?? 'unknown', actor: u.username, model: r.model, status: 'INVALID_OUTPUT', errorCode: r.stop === 'max_tokens' ? 'AI_MAX_TOKENS' : 'AI_BAD_JSON' });
        throw new HttpException({ statusCode: 502, code: 'AI_BAD_OUTPUT', message: 'AI trả kết quả không đọc được. Chụp lại rõ hơn hoặc nhập tay.' }, HttpStatus.BAD_GATEWAY);
      }
      const today = vnToday();
      const docs = raw.map((d) => normalizeIdentityDocument(d, today, images.length)).filter((d): d is NonNullable<typeof d> => !!d);
      const persons = groupIdentityDocuments(docs).map((p) => ({ ...p, scanned: ocrPersonToScanned(p) }));
      await this.audit.log(this.prisma, {
        actor: u.username,
        propertyId,
        action: 'ai.ocr_identity',
        entity: 'ai_ocr',
        entityId: dto.reservationId,
        after: {
          images: images.length,
          consent: true,
          localTried: true,
          model: r.model,
          tierFallback: r.tierFallback,
          documents: docs.map((d) => ({ type: d.documentType, number: maskDocNo(d.documentNumber), nationality: d.nationality, confidence: Math.round(d.confidenceScore * 100) / 100, lowConfidence: d.lowConfidence, mrzVerified: d.mrzVerified })),
        },
        sensitive: true,
      });
      return { persons, documents: docs.length, images: images.length, model: r.model, tierFallback: r.tierFallback };
    } finally {
      // Xoá ảnh khỏi bộ nhớ ngay sau khi dùng
      for (const f of files ?? []) f.buffer?.fill(0);
    }
  }
}

@Controller()
export class AiOcrController {
  constructor(private readonly svc: AiOcrService) {}

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'param:propertyId') @Perm('AI.OCR') @Sensitive() @Post('properties/:propertyId/ai/ocr/identity-document') @HttpCode(200)
  @UseInterceptors(FilesInterceptor('images', OCR_MAX_IMAGES + 1, { limits: { fileSize: OCR_MAX_IMAGE_BYTES + 1, files: OCR_MAX_IMAGES + 1, fields: 10 } }))
  read(@Param('propertyId') pid: string, @UploadedFiles() files: Express.Multer.File[] | undefined, @Body() dto: OcrDto, @CurrentUser() u: AuthUser) {
    return this.svc.read(pid, files, dto, u);
  }
}
