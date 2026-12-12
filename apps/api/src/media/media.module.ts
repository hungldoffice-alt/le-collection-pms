import { Global, Module } from '@nestjs/common';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { TempCleanupService } from './temp-cleanup.service';

/** Global: trang đặt phòng (booking) và kiểm tra PCCC (inspections) dùng MediaService */
@Global()
@Module({ controllers: [MediaController], providers: [MediaService, TempCleanupService], exports: [MediaService] })
export class MediaModule {}
