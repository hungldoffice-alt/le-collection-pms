import { Module } from '@nestjs/common';
import { EnvironmentController } from './environment.controller';
import { EnvironmentService } from './environment.service';

/** Phase 137: nhật ký trạm xử lý nước thải, vượt chuẩn (mở phiếu kỹ thuật), chứng từ chất thải nguy hại (MediaService, Redis, realtime là global) */
@Module({ controllers: [EnvironmentController], providers: [EnvironmentService] })
export class EnvironmentModule {}
