import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Sensitive, Perm } from '../auth/decorators';
import { AddPreferenceDto, GuestListQuery, MergeGuestsDto, PiiRevealDto, PurgeIdDto, RemovePreferenceDto, UpdateGuestDto } from './dto';
import { GuestsService } from './guests.service';
import { IdRetentionService } from './id-retention';

const CRM = [Role.FRONT_OFFICE, Role.MANAGER, Role.SALES];
/** Phase 112: nhà hàng, spa ghi được dị ứng / ăn kiêng cho khách mình phục vụ */
const PREF = [...CRM, Role.FNB, Role.SPA];

@Controller()
export class GuestsController {
  constructor(
    private readonly guests: GuestsService,
    private readonly retention: IdRetentionService,
  ) {}

  /** Xoá số giấy tờ quá thời hạn lưu. Mặc định chạy thử (chỉ đếm); apply=true mới xoá. */
  @Allow([Role.MANAGER], 'any')
  @Post('privacy/purge-id-documents')
  @Perm('SYS.PRIVACY')
  purgeIds(@Body() dto: PurgeIdDto, @CurrentUser() u: AuthUser) {
    return this.retention.purge({ days: dto.days, apply: dto.apply === true, actor: u.username });
  }

  /** Danh sách hồ sơ khách: tìm theo tên, điện thoại, email, số giấy tờ, mã đặt phòng, nhãn; lọc VIP, blacklist */
  @Allow(CRM, 'any')
  @Get('guests')
  list(@Query() q: GuestListQuery, @CurrentUser() u: AuthUser) {
    return this.guests.list(q, u);
  }

  /** Các nhóm hồ sơ nghi trùng để rà soát và gộp */
  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'any')
  @Get('guests/duplicates')
  duplicates(@CurrentUser() u: AuthUser) {
    return this.guests.duplicates(u);
  }

  @Allow(CRM, 'any')
  @Sensitive()
  @Get('guests/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.guests.get(id, u);
  }

  @Allow(CRM, 'any')
  @Sensitive()
  @Perm('FO.GUEST.PII')
  @HttpCode(200)
  @Post('guests/:id/pii')
  revealPii(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PiiRevealDto, @CurrentUser() u: AuthUser) {
    return this.guests.revealPii(id, dto.reason, u);
  }

  @Allow(CRM, 'any')
  @Patch('guests/:id')
  @Perm('FO.GUEST.EDIT')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateGuestDto, @CurrentUser() u: AuthUser) {
    return this.guests.update(id, dto, u);
  }

  /** Phase 112: hồ sơ hợp nhất toàn chuỗi: giá trị trọn đời, số đêm theo cơ sở, hạng gợi ý */
  @Allow(CRM, 'any')
  @Get('guests/:id/golden')
  golden(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.guests.golden(id, u);
  }

  @Allow(PREF, 'any')
  @Get('guests/:id/preferences')
  preferences(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.guests.preferences(id, u);
  }

  @Allow(PREF, 'any')
  @Perm('FO.GUEST.PREF')
  @Post('guests/:id/preferences')
  addPreference(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddPreferenceDto, @CurrentUser() u: AuthUser) {
    return this.guests.addPreference(id, dto, u);
  }

  @Allow(PREF, 'any')
  @Perm('FO.GUEST.PREF')
  @HttpCode(200)
  @Post('guests/:id/preferences/:prefId/remove')
  removePreference(@Param('id', ParseUUIDPipe) id: string, @Param('prefId', ParseUUIDPipe) prefId: string, @Body() dto: RemovePreferenceDto, @CurrentUser() u: AuthUser) {
    return this.guests.removePreference(id, prefId, dto.reason, u);
  }

  @Allow(CRM, 'any')
  @Perm('FO.GUEST.EDIT')
  @HttpCode(200)
  @Post('guests/:id/apply-tier')
  applyTier(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.guests.applyTier(id, u);
  }

  @Allow([Role.FRONT_OFFICE, Role.MANAGER], 'any')
  @Post('guests/:id/merge')
  @Perm('FO.GUEST.MERGE')
  merge(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MergeGuestsDto, @CurrentUser() u: AuthUser) {
    return this.guests.merge(id, dto, u);
  }
}
