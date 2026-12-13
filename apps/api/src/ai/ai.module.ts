import { Module } from '@nestjs/common';
import { BiModule } from '../bi/bi.module';
import { BookingModule } from '../booking/booking.module';
import { OmnichannelModule } from '../omnichannel/omnichannel.module';
import { ReportsModule } from '../reports/reports.module';
import { AiConciergeController, AiConciergeService } from './concierge';
import { CopilotController, CopilotService } from './copilot';
import { AiGatewayService } from './gateway.service';
import { AiOcrController, AiOcrService } from './ocr';
import { AiSettingsController, AiSettingsService } from './settings';

/**
 * Bộ AI (13/12/2026): cổng AI dùng chung (nhà cung cấp, giới hạn token theo cơ sở, nhật ký), cài đặt theo cơ sở,
 * đọc giấy tờ bằng AI khi máy không đọc được QR / MRZ, trợ lý điều hành (Ctrl+J, công cụ chỉ đọc theo quyền người hỏi),
 * lễ tân AI trên hộp thư khách (phòng trống, giữ phòng 15 phút kèm VietQR, chuyển nhân viên).
 * Prisma, Redis, Audit là global.
 */
@Module({
  imports: [ReportsModule, BiModule, OmnichannelModule, BookingModule],
  controllers: [AiSettingsController, AiOcrController, CopilotController, AiConciergeController],
  providers: [AiGatewayService, AiSettingsService, AiOcrService, CopilotService, AiConciergeService],
  exports: [AiGatewayService],
})
export class AiModule {}
