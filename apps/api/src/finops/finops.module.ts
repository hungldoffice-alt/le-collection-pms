import { Module } from '@nestjs/common';
import { FinopsController } from './finops.controller';
import { FinopsService, StorageTierService } from './finops.service';

/** Phase 144: chi phí hạ tầng mỗi phòng, nén ảnh cũ, kho lạnh (Prisma, Redis, Audit là global) */
@Module({ controllers: [FinopsController], providers: [FinopsService, StorageTierService] })
export class FinopsModule {}
