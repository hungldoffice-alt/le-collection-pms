/// <reference types="multer" />
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm, Public } from '../auth/decorators';
import { MediaListQuery, MediaReviewDto, MediaUpdateDto, MediaUploadDto } from './dto';
import { mediaMaxBytes } from './media-storage';
import { MediaService } from './media.service';

const MEDIA = [Role.MANAGER, Role.SALES];
const VIEW = [Role.MANAGER, Role.SALES, Role.FRONT_OFFICE, Role.HOUSEKEEPING, Role.SPA];

/**
 * Giới hạn ngay ở tầng nhận tệp (multer) để tệp quá lớn không nằm hết vào bộ nhớ. Không khai storage: multer mặc định giữ trong bộ nhớ
 * (file.buffer). Không import 'multer' trực tiếp vì api không khai báo gói này (pnpm không cho với tới, bản build chạy sẽ lỗi).
 */
export const uploadInterceptor = () => FileInterceptor('file', { limits: { fileSize: mediaMaxBytes() + 1, files: 1, fields: 10 } });

function send(res: Response, f: { data: Buffer; mime: string; etag: string; filename: string }, cache: string) {
  res.setHeader('Content-Type', f.mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename="${f.filename}"`);
  res.setHeader('Cache-Control', cache);
  res.setHeader('ETag', f.etag);
  // PDF mở trong trình duyệt: không cho chạy mã nhúng, không nhúng khung từ trang khác
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'");
  res.end(f.data);
}

/** Phase 82: kho ảnh / tài liệu theo cơ sở (DAM) */
@Controller()
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @Allow(MEDIA, 'param:propertyId')
  @Perm('SM.MEDIA')
  @Get('properties/:propertyId/media')
  list(@Param('propertyId') pid: string, @Query() q: MediaListQuery) {
    return this.media.list(pid, q);
  }

  @Allow(MEDIA, 'param:propertyId')
  @Perm('SM.MEDIA')
  @Post('properties/:propertyId/media')
  @UseInterceptors(uploadInterceptor())
  upload(@Param('propertyId') pid: string, @UploadedFile() file: Express.Multer.File | undefined, @Body() dto: MediaUploadDto, @CurrentUser() u: AuthUser) {
    return this.media.upload(pid, file, dto, u);
  }

  @Allow(MEDIA, 'param:propertyId')
  @Perm('SM.MEDIA')
  @Patch('properties/:propertyId/media/:id')
  update(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MediaUpdateDto, @CurrentUser() u: AuthUser) {
    return this.media.update(pid, id, dto, u);
  }

  @Allow([Role.MANAGER], 'param:propertyId')
  @Perm('SM.MEDIA.APPROVE')
  @Post('properties/:propertyId/media/:id/review')
  review(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MediaReviewDto, @CurrentUser() u: AuthUser) {
    return this.media.review(pid, id, dto, u);
  }

  @Allow(MEDIA, 'param:propertyId')
  @Perm('SM.MEDIA')
  @Post('properties/:propertyId/media/:id/archive')
  archive(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.media.archive(pid, id, u);
  }

  /** Tệp cho nhân viên đã đăng nhập (mọi trạng thái, kể cả ảnh kiểm tra); kế toán xem được bản scan biên bản nghiệm thu; nhà hàng xem ảnh kiểm tra chất lượng (Phase 119); thủ kho xem ảnh nhận hàng mua không hoá đơn (Phase 122) */
  @Allow([...VIEW, Role.ACCOUNTANT, Role.FNB, Role.STOREKEEPER], 'param:propertyId')
  @Get('properties/:propertyId/media/:id/file')
  async file(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Query('thumb') thumb: string | undefined, @Res() res: Response) {
    send(res, await this.media.file(pid, id, thumb === '1'), 'private, max-age=300');
  }

  /** Tệp công khai cho trang đặt phòng: chỉ ảnh đã duyệt */
  @Public()
  @Get('public/media/:id')
  async publicFile(@Param('id', ParseUUIDPipe) id: string, @Query('thumb') thumb: string | undefined, @Res() res: Response) {
    send(res, await this.media.publicFile(id, thumb === '1'), 'public, max-age=86400');
  }
}
