import { Module } from '@nestjs/common';
import { BookingModule } from '../booking/booking.module';
import { MessagingModule } from '../messaging/messaging.module';
import { PaymentsModule } from '../payments/payments.module';
import { ReservationsModule } from '../reservations/reservations.module';
import { GuestInboxController, GuestInboxService } from './guest-inbox';
import { PrearrivalController, PrearrivalService } from './prearrival';
import { SoftHoldController, SoftHoldService } from './soft-hold';
import { WinbackController, WinbackService } from './winback';

/**
 * Part 42 (Phase 165–168): hộp thư khách đa kênh (Zalo OA, WhatsApp, chat web), giữ phòng 15 phút kèm VietQR cọc,
 * nhận phòng trước qua đường dẫn, mời khách cũ quay lại đặt trực tiếp. Prisma, Redis, Audit, Realtime là global.
 */
@Module({
  imports: [ReservationsModule, PaymentsModule, BookingModule, MessagingModule],
  controllers: [GuestInboxController, SoftHoldController, PrearrivalController, WinbackController],
  providers: [GuestInboxService, SoftHoldService, PrearrivalService, WinbackService],
  exports: [GuestInboxService, SoftHoldService],
})
export class OmnichannelModule {}
