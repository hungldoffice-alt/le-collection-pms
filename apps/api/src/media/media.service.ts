import { BadRequestException, ConflictException, GoneException, Injectable, NotFoundException, PayloadTooLargeException, UnsupportedMediaTypeException } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { MediaCategory, MediaStatus } from '@lc/db';
import { MEDIA_EXT, imageSize, isVideoMime, sniffMime, validateMedia, type MediaCategoryCode } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { MediaListQuery, MediaReviewDto, MediaUpdateDto, MediaUploadDto } from './dto';
import { makeThumbnail, mediaMaxBytes, mediaVideoMaxBytes, readMedia, readMediaTier, writeMedia } from './media-storage';

const PRIVATE: MediaCategory[] = [MediaCategory.INSPECTION, MediaCategory.CERTIFICATE, MediaCategory.DAMAGE, MediaCategory.QA, MediaCategory.LOCAL_PURCHASE, MediaCategory.INCIDENT, MediaCategory.ENVIRONMENT, MediaCategory.LOST_FOUND, MediaCategory.LAUNDRY, MediaCategory.CONTRACT, MediaCategory.FREIGHT, MediaCategory.HK_CHECK, MediaCategory.ROOM_DEFECT];
/**
 * Phase 133: tệp hồ sơ sự cố chỉ mở qua hồ sơ (kiểm quyền SEC.LIABILITY.READ, ghi nhật ký), không qua đường tệp chung.
 * Phase 137: bản scan chứng từ chất thải nguy hại chỉ mở qua chứng từ (HK.ENV, ghi nhật ký).
 * Phase 149: ảnh đồ thất lạc chỉ mở qua sổ đồ thất lạc (HK.LOSTFOUND, ghi nhật ký).
 * 13/12/2026: ảnh, video kiểm tra phòng và báo lỗi phòng chỉ mở qua màn hình buồng phòng (HK.ROOMCHECK / HK.MAINT, ghi nhật ký).
 */
const SEALED: MediaCategory[] = [MediaCategory.INCIDENT, MediaCategory.ENVIRONMENT, MediaCategory.LOST_FOUND, MediaCategory.LAUNDRY, MediaCategory.CONTRACT, MediaCategory.FREIGHT, MediaCategory.HK_CHECK, MediaCategory.ROOM_DEFECT];
const isPrivate = (c: MediaCategory) => PRIVATE.includes(c);

const ERR: Record<string, string> = {
  EMPTY: 'Tệp rỗng',
  TOO_LARGE: 'Tệp quá lớn',
  UNKNOWN_TYPE: 'Không nhận ra định dạng tệp. Chỉ nhận JPEG, PNG, WebP, PDF, hoặc video MP4 / WebM / MOV cho kiểm tra phòng (kiểm theo nội dung tệp, không theo đuôi tên).',
  TYPE_NOT_ALLOWED: 'Loại tệp này không dùng được cho mục đã chọn (ảnh phòng / ảnh đại diện chỉ nhận ảnh, video chỉ dùng cho kiểm tra phòng, báo lỗi phòng)',
};

/** Đường dẫn công khai (tương đối với API) cho ảnh đã duyệt */
export const publicMediaUrl = (id: string, thumb = false) => `/public/media/${id}${thumb ? '?thumb=1' : ''}`;

type MediaRow = { id: string; propertyId: string | null; category: MediaCategory; status: MediaStatus; storageKey: string; thumbKey: string | null };
function view<T extends MediaRow>(m: T): Omit<T, 'storageKey' | 'thumbKey'> & { hasThumb: boolean; url: string; publicUrl: string | null } {
  const { storageKey: _s, thumbKey, ...rest } = m;
  return { ...rest, hasThumb: !!thumbKey, url: `/properties/${m.propertyId}/media/${m.id}/file`, publicUrl: m.status === MediaStatus.APPROVED && !isPrivate(m.category) ? publicMediaUrl(m.id) : null };
}

/**
 * Phase 82: kho tài sản số (DAM). Tải lên được kiểm "magic bytes", tính SHA-256, chặn trùng, tạo ảnh thu nhỏ; ảnh mới ở trạng thái
 * PENDING, chỉ ảnh APPROVED mới hiện ra trang đặt phòng công khai. Ảnh kiểm tra PCCC (INSPECTION) không bao giờ công khai.
 */
@Injectable()
export class MediaService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Lưu tệp (đã ở bộ nhớ) và tạo bản ghi. Dùng chung cho kho ảnh và ảnh kiểm tra. */
  async store(propertyId: string, file: { buffer: Buffer; originalname?: string } | undefined, meta: { category: MediaCategoryCode; roomTypeId?: string | null; title?: string; altText?: string; status?: MediaStatus }, u: AuthUser) {
    if (!file?.buffer) throw new BadRequestException('Chưa chọn tệp');
    const bytes = new Uint8Array(file.buffer);
    const v = validateMedia(bytes, meta.category, mediaMaxBytes(), mediaVideoMaxBytes());
    if ('error' in v) {
      if (v.error === 'TOO_LARGE') {
        const video = isVideoMime(sniffMime(bytes));
        throw new PayloadTooLargeException(`${ERR.TOO_LARGE} (tối đa ${Math.round((video ? mediaVideoMaxBytes() : mediaMaxBytes()) / 1048576)} MB${video ? ' cho video' : ''})`);
      }
      if (v.error === 'EMPTY') throw new BadRequestException(ERR.EMPTY);
      throw new UnsupportedMediaTypeException(ERR[v.error]);
    }
    if (meta.roomTypeId) {
      const rt = await this.prisma.roomType.findFirst({ where: { id: meta.roomTypeId, propertyId }, select: { id: true } });
      if (!rt) throw new BadRequestException('Hạng phòng không thuộc cơ sở này');
    }
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (!isPrivate(meta.category as MediaCategory)) {
      const dup = await this.prisma.mediaAsset.findFirst({ where: { propertyId, sha256, status: { not: MediaStatus.ARCHIVED }, category: { notIn: PRIVATE } }, select: { id: true, title: true } });
      if (dup) throw new ConflictException(`Ảnh này đã có trong kho${dup.title ? ` ("${dup.title}")` : ''}`);
    }
    const id = randomUUID();
    const ext = MEDIA_EXT[v.mime];
    const month = new Date().toISOString().slice(0, 7);
    const base = `${propertyId.replace(/[^A-Za-z0-9_-]/g, '_')}/${month}/${id}`;
    const size = v.mime === 'application/pdf' || isVideoMime(v.mime) ? null : imageSize(bytes, v.mime);
    await writeMedia(`${base}.${ext}`, bytes);
    const thumb = makeThumbnail(bytes, v.mime);
    if (thumb) await writeMedia(`${base}.thumb.jpg`, thumb);
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.mediaAsset.create({
        data: {
          id, propertyId, roomTypeId: meta.roomTypeId ?? null, category: meta.category as MediaCategory, status: meta.status ?? MediaStatus.PENDING,
          title: meta.title?.trim() || null, altText: meta.altText?.trim() || null, mime: v.mime, ext, sizeBytes: bytes.length, sha256,
          width: size?.width ?? null, height: size?.height ?? null, storageKey: `${base}.${ext}`, thumbKey: thumb ? `${base}.thumb.jpg` : null, uploadedBy: u.username,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'media.upload', entity: 'media_asset', entityId: m.id, after: { category: m.category, mime: m.mime, sizeBytes: m.sizeBytes, sha256, roomTypeId: m.roomTypeId } });
      return view(m);
    });
  }

  upload(propertyId: string, file: { buffer: Buffer } | undefined, dto: MediaUploadDto, u: AuthUser) {
    return this.store(propertyId, file, { category: dto.category, roomTypeId: dto.roomTypeId, title: dto.title, altText: dto.altText }, u);
  }

  async list(propertyId: string, q: MediaListQuery) {
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        propertyId,
        category: q.category ? (q.category as MediaCategory) : { notIn: PRIVATE },
        status: q.status ? (q.status as MediaStatus) : { not: MediaStatus.ARCHIVED },
        ...(q.roomTypeId ? { roomTypeId: q.roomTypeId } : {}),
      },
      orderBy: [{ category: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'desc' }],
      take: 500,
    });
    const types = await this.prisma.roomType.findMany({ where: { propertyId }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } });
    const counts = await this.prisma.mediaAsset.groupBy({ by: ['status'], where: { propertyId, category: { notIn: PRIVATE } }, _count: true });
    return { rows: rows.map(view), roomTypes: types, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
  }

  private async get(propertyId: string, id: string) {
    const m = await this.prisma.mediaAsset.findFirst({ where: { id, propertyId } });
    if (!m) throw new NotFoundException('Không tìm thấy ảnh');
    return m;
  }

  async update(propertyId: string, id: string, dto: MediaUpdateDto, u: AuthUser) {
    const m = await this.get(propertyId, id);
    if (isPrivate(m.category)) throw new ConflictException('Ảnh kiểm tra / biên bản không sửa được');
    if (dto.roomTypeId) {
      const rt = await this.prisma.roomType.findFirst({ where: { id: dto.roomTypeId, propertyId }, select: { id: true } });
      if (!rt) throw new BadRequestException('Hạng phòng không thuộc cơ sở này');
    }
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.mediaAsset.update({
        where: { id },
        data: { title: dto.title === undefined ? undefined : dto.title.trim() || null, altText: dto.altText === undefined ? undefined : dto.altText.trim() || null, sortOrder: dto.sortOrder, roomTypeId: dto.roomTypeId === undefined ? undefined : dto.roomTypeId },
      });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'media.update', entity: 'media_asset', entityId: id, before: { title: m.title, roomTypeId: m.roomTypeId, sortOrder: m.sortOrder }, after: dto });
      return view(r);
    });
  }

  async review(propertyId: string, id: string, dto: MediaReviewDto, u: AuthUser) {
    const m = await this.get(propertyId, id);
    if (isPrivate(m.category)) throw new ConflictException('Ảnh kiểm tra / biên bản không cần duyệt');
    if (m.status === MediaStatus.ARCHIVED) throw new ConflictException('Ảnh đã lưu trữ');
    const status = dto.decision === 'APPROVE' ? MediaStatus.APPROVED : MediaStatus.REJECTED;
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.mediaAsset.update({ where: { id }, data: { status, reviewedBy: u.username, reviewedAt: new Date(), rejectReason: status === MediaStatus.REJECTED ? dto.reason!.trim() : null } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: dto.decision === 'APPROVE' ? 'media.approve' : 'media.reject', entity: 'media_asset', entityId: id, before: { status: m.status }, after: { status, reason: dto.reason, uploadedBy: m.uploadedBy } });
      return view(r);
    });
  }

  async archive(propertyId: string, id: string, u: AuthUser) {
    const m = await this.get(propertyId, id);
    if (isPrivate(m.category)) throw new ConflictException('Ảnh kiểm tra / biên bản là bằng chứng, không lưu trữ được');
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.mediaAsset.update({ where: { id }, data: { status: MediaStatus.ARCHIVED } });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'media.archive', entity: 'media_asset', entityId: id, before: { status: m.status } });
      return view(r);
    });
  }

  /** Tệp cho nhân viên (mọi trạng thái) */
  async file(propertyId: string, id: string, thumb: boolean) {
    const m = await this.get(propertyId, id);
    if (SEALED.includes(m.category)) throw new NotFoundException('Không tìm thấy ảnh');
    return this.read(m, thumb);
  }

  /**
   * Phase 133: tệp niêm phong (hồ sơ sự cố); nơi gọi đã kiểm quyền và ghi nhật ký. Kèm sha256 tính lại từ tệp để đối chiếu.
   * 13/12/2026: `thumb` cho ảnh thu nhỏ (danh sách ảnh kiểm tra phòng); video đã tự xoá sau số ngày giữ trả 410.
   */
  async sealedFile(propertyId: string, id: string, thumb = false) {
    const m = await this.get(propertyId, id);
    if (!SEALED.includes(m.category)) throw new NotFoundException('Không tìm thấy tệp');
    if (m.purgedAt) throw new GoneException('Tệp đã tự xoá khi hết hạn lưu');
    const f = await this.read(m, thumb);
    return { ...f, sha256: thumb ? m.sha256 : createHash('sha256').update(f.data).digest('hex'), storedSha256: m.sha256 };
  }

  /** Tệp công khai: chỉ ảnh đã duyệt, không phải ảnh kiểm tra */
  async publicFile(id: string, thumb: boolean) {
    const m = await this.prisma.mediaAsset.findFirst({ where: { id, status: MediaStatus.APPROVED, category: { notIn: PRIVATE } } });
    if (!m) throw new NotFoundException('Không tìm thấy');
    return this.read(m, thumb);
  }

  /** Phase 144: tệp đã chuyển kho lạnh đọc từ MEDIA_COLD_DIR (ảnh thu nhỏ luôn ở kho nóng) */
  private async read(m: { storageKey: string; thumbKey: string | null; mime: string; sha256: string; ext: string; id: string; tier?: string }, thumb: boolean) {
    const useThumb = thumb && !!m.thumbKey;
    try {
      const data = useThumb ? await readMedia(m.thumbKey!) : await readMediaTier(m.storageKey, m.tier);
      return { data, mime: useThumb ? 'image/jpeg' : m.mime, etag: `"${m.sha256.slice(0, 16)}${useThumb ? '-t' : ''}"`, filename: `${m.id}.${useThumb ? 'jpg' : m.ext}` };
    } catch {
      throw new NotFoundException('Tệp không còn trên máy chủ');
    }
  }

  /** Ảnh đã duyệt cho trang đặt phòng: ảnh đại diện mỗi cơ sở, ảnh theo hạng phòng */
  async approvedFor(propertyIds: string[]) {
    if (!propertyIds.length) return [];
    return this.prisma.mediaAsset.findMany({
      where: { propertyId: { in: propertyIds }, status: MediaStatus.APPROVED, category: { in: [MediaCategory.HERO, MediaCategory.ROOM_GALLERY] } },
      select: { id: true, propertyId: true, roomTypeId: true, category: true, altText: true, title: true, thumbKey: true, width: true, height: true },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
  }
}

export const mediaImage = (m: { id: string; altText: string | null; title: string | null; thumbKey: string | null; width: number | null; height: number | null }) => ({
  url: publicMediaUrl(m.id),
  thumbUrl: m.thumbKey ? publicMediaUrl(m.id, true) : publicMediaUrl(m.id),
  alt: m.altText ?? m.title ?? '',
  width: m.width,
  height: m.height,
});

