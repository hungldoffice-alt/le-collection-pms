import { Module } from '@nestjs/common';
import { AiGatewayService } from './gateway.service';
import { AiOcrController, AiOcrService } from './ocr';
import { AiSettingsController, AiSettingsService } from './settings';

/**
 * Bộ AI (13/12/2026): cổng AI dùng chung (nhà cung cấp, giới hạn token theo cơ sở, nhật ký), cài đặt theo cơ sở,
 * đọc giấy tờ bằng AI khi máy không đọc được QR / MRZ. Prisma, Redis, Audit là global.
 */
@Module({
  controllers: [AiSettingsController, AiOcrController],
  providers: [AiGatewayService, AiSettingsService, AiOcrService],
  exports: [AiGatewayService],
})
export class AiModule {}
