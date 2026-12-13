import { Module } from '@nestjs/common';
import { BiModule } from '../bi/bi.module';
import { ReportsModule } from '../reports/reports.module';
import { CopilotController, CopilotService } from './copilot';
import { AiGatewayService } from './gateway.service';
import { AiOcrController, AiOcrService } from './ocr';
import { AiSettingsController, AiSettingsService } from './settings';

/**
 * Bộ AI (13/12/2026): cổng AI dùng chung (nhà cung cấp, giới hạn token theo cơ sở, nhật ký), cài đặt theo cơ sở,
 * đọc giấy tờ bằng AI khi máy không đọc được QR / MRZ, trợ lý điều hành (Ctrl+J, công cụ chỉ đọc theo quyền người hỏi).
 * Prisma, Redis, Audit là global.
 */
@Module({
  imports: [ReportsModule, BiModule],
  controllers: [AiSettingsController, AiOcrController, CopilotController],
  providers: [AiGatewayService, AiSettingsService, AiOcrService, CopilotService],
  exports: [AiGatewayService],
})
export class AiModule {}
